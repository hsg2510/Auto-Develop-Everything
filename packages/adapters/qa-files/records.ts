import { readdir } from 'node:fs/promises';
import pathsUtil from 'node:path';
import {
    bugSchema,
    qaLedgerSchema,
    type Bug,
    type QaLedger,
    type SpecProblem,
} from '@ade/contracts';
import { readBug, renderBug } from './bug-report.js';
import { findFolder, makeFolder, readOwn, replaceFile, UnsafePath } from './store.js';
import { compare } from './text.js';
import { mapLimited } from './walk.js';

const home = ['docs', 'qa'];
const bugHome = [...home, 'bugs'];
const ledgerFile = [...home, 'ledger.json'].join('/');
const emptyLedger: QaLedger = { version: 1, entries: [] };

export interface Records {
    readonly bugs: readonly Bug[];
    readonly ledger: QaLedger;
    readonly problems: readonly SpecProblem[];
}

function linked(part: string): SpecProblem {
    return {
        file: part,
        line: 1,
        message: '링크나 다른 종류의 파일입니다. 프로젝트 안의 실제 파일과 폴더로 바꾸세요.',
    };
}
/** A place that must not be read is reported like any other mistake in the project. */
async function guarded<T>(work: Promise<T>, otherwise: (problem: SpecProblem) => T): Promise<T> {
    try {
        return await work;
    } catch (error) {
        if (error instanceof UnsafePath) return otherwise(linked(error.part));
        throw error;
    }
}

type BugRecords = Omit<Records, 'ledger'>;
function withoutBug(problem: SpecProblem): BugRecords {
    return { bugs: [], problems: [problem] };
}
async function loadBug(folder: string, name: string): Promise<BugRecords> {
    const file = [...bugHome, name].join('/');
    const report = await readOwn(pathsUtil.join(folder, name), file);
    const read = readBug(name.slice(0, -'.md'.length), report ?? '');
    return 'bug' in read ? { bugs: [read.bug], problems: [] } : withoutBug({ file, ...read });
}
async function loadBugs(root: string): Promise<BugRecords> {
    const folder = await findFolder(root, bugHome);
    if (folder === undefined) return { bugs: [], problems: [] };
    const all = await readdir(folder);
    const names = all
        .filter((name) => name.endsWith('.md') && name !== 'README.md' && !name.startsWith('_'))
        .toSorted(compare);
    const read = await mapLimited(names, 16, (name) => guarded(loadBug(folder, name), withoutBug));
    return {
        bugs: read.flatMap(({ bugs }) => bugs),
        problems: read.flatMap(({ problems }) => problems),
    };
}

function parseLedger(json: string): QaLedger | undefined {
    try {
        return qaLedgerSchema.safeParse(JSON.parse(json)).data;
    } catch {
        return undefined;
    }
}
async function loadLedger(root: string): Promise<Omit<Records, 'bugs'>> {
    const folder = await findFolder(root, home);
    if (folder === undefined) return { ledger: emptyLedger, problems: [] };
    const json = await readOwn(pathsUtil.join(folder, 'ledger.json'), ledgerFile);
    if (json === undefined) return { ledger: emptyLedger, problems: [] };
    const ledger = parseLedger(json);
    if (ledger) return { ledger, problems: [] };
    const message =
        '확인 기록을 읽을 수 없습니다. 이전 내용으로 되돌리세요. 파일을 지우면 모두 다시 확인합니다.';
    return { ledger: emptyLedger, problems: [{ file: ledgerFile, line: 1, message }] };
}

export async function loadRecords(root: string): Promise<Records> {
    const [found, kept] = await Promise.all([
        guarded(loadBugs(root), withoutBug),
        guarded<Omit<Records, 'bugs'>>(loadLedger(root), (problem) => ({
            ledger: emptyLedger,
            problems: [problem],
        })),
    ]);
    // Both look into `docs/qa` and report the same link.
    const problems = [...found.problems, ...kept.problems];
    const unique = new Map(problems.map((problem) => [problem.file, problem]));
    return { bugs: found.bugs, ledger: kept.ledger, problems: [...unique.values()] };
}
/** Returns the path of the report relative to the project. */
export async function storeBug(root: string, input: Bug, capture?: string): Promise<string> {
    const bug = bugSchema.parse(input);
    const file = [...bugHome, `${bug.id}.md`].join('/');
    const path = pathsUtil.join(await makeFolder(root, bugHome), `${bug.id}.md`);
    await replaceFile(path, renderBug(bug, capture, await readOwn(path, file)));
    return file;
}
export async function storeLedger(root: string, input: QaLedger): Promise<void> {
    const ledger = qaLedgerSchema.parse(input);
    const path = pathsUtil.join(await makeFolder(root, home), 'ledger.json');
    await replaceFile(path, JSON.stringify(ledger, null, 4) + '\n');
}
