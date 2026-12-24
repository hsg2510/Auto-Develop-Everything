import { readFile, realpath, stat } from 'node:fs/promises';
import pathsUtil from 'node:path';
import { specSchema, type Spec, type SpecProblem } from '@ade/contracts';
import { CodeDigests, type CodeState } from './digest.js';
import { readSpec, type Draft } from './spec.js';
import { orMissing } from './store.js';
import { compare, short } from './text.js';
import { mapLimited, walk } from './walk.js';

export interface Documents {
    readonly specs: readonly Spec[];
    readonly problems: readonly SpecProblem[];
    /** Never keep a document from being used. */
    readonly warnings: readonly SpecProblem[];
}
const folder = 'docs/specs';

/** Two documents with the same ID contradict each other. Nobody knows which one is right. */
function repeated(drafts: readonly Draft[]): readonly SpecProblem[] {
    const all = drafts.flatMap(({ file, feature, subjects }) =>
        [...(feature ? [feature] : []), ...subjects].map((named) => ({ file, ...named }))
    );
    const places = Map.groupBy(all, ({ id }) => id);
    return [...places.values()].flatMap((same) =>
        same.flatMap((own, index): readonly SpecProblem[] => {
            // Within one document the first place is the right one.
            const other = same.find((item, at) => item.file !== own.file || at < index);
            if (other === undefined) return [];
            const where = other.file === own.file ? '' : `${other.file}의 `;
            const message = `ID ‘${own.id}’가 ${where}${String(other.line)}번째 줄과 겹칩니다. 새 ID를 주세요.`;
            return [{ file: own.file, line: own.line, message }];
        })
    );
}

function codeProblems(
    { status, code }: Pick<Spec, 'status' | 'code'>,
    { missing, outside }: Omit<CodeState, 'digest'>
): readonly string[] {
    const wrong = outside.map((path) => `프로젝트 밖의 코드는 적을 수 없습니다: ${short(path)}`);
    // The code of a draft does not have to exist yet.
    if (status !== 'ready') return wrong;
    const lost = missing.map((path) => `code에 적은 파일이 없습니다: ${short(path)}`);
    const none = code.length > 0 ? [] : ['ready인 명세에는 code에 구현 파일이나 폴더를 적으세요.'];
    return [...wrong, ...lost, ...none];
}

function byPlace(one: SpecProblem, other: SpecProblem): number {
    return compare(one.file, other.file) || one.line - other.line;
}

class Library {
    readonly #digests: CodeDigests;
    constructor(private readonly root: string) {
        this.#digests = new CodeDigests(root);
    }
    async read(file: string): Promise<Draft> {
        return readSpec(file, await readFile(pathsUtil.join(this.root, file), 'utf8'));
    }
    /** Adds the state of the code that the document names. */
    async finish({ file, spec, codeLine, problems }: Draft): Promise<Omit<Documents, 'warnings'>> {
        if (!spec) return { specs: [], problems: [] };
        const { digest, ...state } = await this.#digests.of(spec.code);
        const wrong = codeProblems(spec, state).map((message) => ({
            file,
            line: codeLine,
            message,
        }));
        // What is wrong with an unfinished document has been said already.
        if (problems.length + wrong.length > 0) return { specs: [], problems: wrong };
        const parsed = specSchema.safeParse({ ...spec, codeDigest: digest });
        if (parsed.success) return { specs: [parsed.data], problems: [] };
        const where = short(parsed.error.issues[0]?.path.join('.') ?? '');
        const message = `너무 길거나 형식이 틀린 내용이 있습니다: ${where}`;
        return { specs: [], problems: [{ file, line: 1, message }] };
    }
}

async function hasFolder(root: string): Promise<boolean | SpecProblem> {
    const real = await orMissing(realpath(pathsUtil.join(root, folder)));
    if (real === undefined) return false;
    const info = await stat(real);
    if (info.isDirectory() && real.startsWith(root + pathsUtil.sep)) return true;
    return { file: folder, line: 1, message: '프로젝트 안의 폴더여야 합니다.' };
}
function isDocument(path: string): boolean {
    const name = pathsUtil.posix.basename(path);
    return name.endsWith('.md') && name !== 'README.md' && !name.startsWith('_');
}
/** Reads every feature document. One with a problem is left out, the others still load. */
export async function loadSpecs(root: string): Promise<Documents> {
    const found = await hasFolder(root);
    if (found !== true)
        return { specs: [], problems: found === false ? [] : [found], warnings: [] };
    const files = await walk(root, folder, {
        folder: (path) => !pathsUtil.posix.basename(path).startsWith('_'),
        file: isDocument,
    });
    const library = new Library(root);
    const drafts = await mapLimited(files, 16, (file) => library.read(file));
    const problems = [...drafts.flatMap((draft) => draft.problems), ...repeated(drafts)];
    const specs: Spec[] = [];
    // One after the other, so that the number of open files stays small.
    for (const draft of drafts) {
        const finished = await library.finish(draft);
        specs.push(...finished.specs);
        problems.push(...finished.problems);
    }
    const wrong = new Set(problems.map(({ file }) => file));
    return {
        specs: specs.filter(({ file }) => !wrong.has(file)),
        problems: problems.toSorted(byPlace),
        warnings: drafts.flatMap((draft) => draft.warnings).toSorted(byPlace),
    };
}
