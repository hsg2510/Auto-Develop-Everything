import { createHash } from 'node:crypto';
import path from 'node:path';
import type { FactOf, SourceFact } from '@ade/contracts';
import type { ProjectSourcesPort, SourceExcerpt } from '@ade/ports';
import { TypeScriptAnalyzer } from './catalog.js';
import { GitReader } from './git.js';
import { factId } from './pages.js';
import { approvedRoot, read, walk } from './project.js';
import { forbidden, generated, isTest, masked, safeText } from './secrets.js';

const MOST = 2000;
const foreignTest = /(?:^|\/)test_[^/]+\.py$|_test\.(?:py|go|rb|exs)$|(?:^|\/)conftest\.py$/u;
const decorated =
    /@\w+(?:\.\w+)*\.(get|post|put|patch|delete|route|websocket)\(\s*(?:path\s*=\s*)?[rf]?["'](\/[^"'\s]*)["']([^\n]*)/gu;
const named = /["'](\/api\/[\w/{}<>:.*-]*)["']/gu;

function testing(file: string): boolean {
    return isTest(file) || foreignTest.test(file);
}
function plain(paths: readonly string[]): readonly string[] {
    return paths.map((item) => path.posix.normalize(item).replace(/\/+$/u, ''));
}
function lineOf(text: string, at: number): number {
    return text.slice(0, at).split('\n').length;
}
function endpoint(file: string, line: number, method: string, address: string): FactOf<'endpoint'> {
    return {
        id: factId(['endpoint', file, method, address]),
        kind: 'endpoint',
        place: { file, line, symbol: null },
        method,
        path: safeText(address),
        needs: [],
        rules: [],
        effects: [],
    };
}
/** Python is not parsed. Addresses in decorators and comparisons are enough to know where to look. */
export function pythonEndpoints(file: string, text: string): readonly SourceFact[] {
    const declared = [...text.matchAll(decorated)].flatMap((match) => {
        const [, verb = '', address = '', rest = ''] = match;
        const listed = [...rest.matchAll(/["'](GET|POST|PUT|PATCH|DELETE)["']/gu)];
        const methods = listed.flatMap(([, method]) => method ?? []);
        const own = verb === 'route' ? 'GET' : verb.toUpperCase();
        const line = lineOf(text, match.index);
        return (methods.length > 0 ? methods : [own]).map((m) => endpoint(file, line, m, address));
    });
    const known = new Set(declared.map((fact) => fact.path));
    const compared = [...text.matchAll(named)]
        .filter(([, address = '']) => !known.has(address))
        .map((match) => endpoint(file, lineOf(text, match.index), 'ANY', match[1] ?? ''));
    return [...new Map([...declared, ...compared].map((fact) => [fact.id, fact])).values()];
}

/** Reads what an author may see of a project: no keys, no hidden files, nothing behind a link. */
export class ProjectExcerpts implements ProjectSourcesPort {
    constructor(private readonly now: () => number) {}
    async read(project: string, paths: readonly string[]): Promise<readonly SourceExcerpt[]> {
        const wanted = plain(paths);
        const within = (file: string) =>
            wanted.some((item) => item === '.' || file === item || file.startsWith(item + '/'));
        return this.#load(project, within);
    }
    async tests(project: string): Promise<readonly SourceExcerpt[]> {
        return this.#load(project, testing);
    }
    async facts(project: string): Promise<readonly SourceFact[]> {
        const { facts } = await new TypeScriptAnalyzer(this.now).analyze({ path: project });
        const python = await this.#load(project, (file) => file.endsWith('.py') && !testing(file));
        return [...facts, ...python.flatMap(({ file, text }) => pythonEndpoints(file, text))];
    }

    async #load(
        project: string,
        wanted: (file: string) => boolean
    ): Promise<readonly SourceExcerpt[]> {
        const root = await approvedRoot(project);
        const listed = (await new GitReader(root).files()) ?? (await walk(root));
        const files = listed.filter((file) => wanted(file) && !forbidden(file)).toSorted();
        const found: SourceExcerpt[] = [];
        for (const file of files.slice(0, MOST)) {
            const data = await read(root, file);
            const text = data && new TextDecoder().decode(data);
            // A picture or an archive has nothing to quote.
            if (!data || text === undefined || text.includes('\0') || generated(text)) continue;
            const digest = createHash('sha256').update(data).digest('hex').slice(0, 24);
            found.push({ file, digest, text: masked(text), test: testing(file) });
        }
        return found;
    }
}
