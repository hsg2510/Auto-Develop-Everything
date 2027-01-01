import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exploreReportSchema, type ExploreReport } from '@ade/contracts';
import { expect, test } from '@playwright/test';
import { hostForChecks } from '../../packages/adapters/qa-sandbox/testing/host.js';
import { startTodo, type Mistakes } from '../support/todo.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = path.join(root, 'apps/cli/dist/index.js');
const code = path.join(root, 'tests/support/browser-qa');

interface Ended {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
}
let folder: string;
function ade(...args: readonly string[]): Promise<Ended> {
    return new Promise((resolve) => {
        const child = execFile(process.execPath, [cli, ...args], (_error, stdout, stderr) => {
            resolve({ code: child.exitCode ?? -1, stdout, stderr });
        });
    });
}
function explore(url: string, ...options: readonly string[]): Promise<Ended> {
    const place = ['--project', path.join(folder, 'app'), '--seed', '7'];
    return ade('--data-dir', path.join(folder, 'data'), 'qa', 'explore', url, ...place, ...options);
}
async function reportOf({ stdout, stderr }: Ended): Promise<ExploreReport> {
    expect(stdout.trim().split('\n'), stderr).toHaveLength(1);
    const { files } = JSON.parse(stdout) as { files: string[] };
    return exploreReportSchema.parse(JSON.parse(await readFile(files[0]!, 'utf8')));
}
async function against(mistakes: Mistakes, ...options: readonly string[]) {
    const app = await startTodo(mistakes);
    try {
        const ended = await explore(app.url, ...options);
        return { ended, report: await reportOf(ended) };
    } finally {
        await app.close();
    }
}

test.beforeEach(async () => {
    folder = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade browser qa ')));
    const own = path.join(folder, 'app/.ade/browser-qa');
    await mkdir(path.join(own, 'lib'), { recursive: true });
    await cp(path.join(code, 'todo.txt'), path.join(own, 'index.mjs'));
    await cp(path.join(code, 'lists.txt'), path.join(own, 'lib/lists.mjs'));
});
test.afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
});

test.describe('where generated code can be confined', () => {
    test.skip(hostForChecks() !== 'works', 'This computer cannot confine generated code');

    test('BROWSER-QA-10 passes an app that keeps its promises', async () => {
        const { ended, report } = await against({});
        expect(report.problems).toEqual([]);
        expect(report.findings).toEqual([]);
        expect(ended.code).toBe(0);
        expect(report).toMatchObject({ verdict: 'passed', stopReason: null, unavailable: 0 });
        // Every state was reached, and nothing in it was left out.
        expect(report.screens.map(({ screen }) => screen).toSorted()).toEqual([
            '할 일 0개',
            '할 일 1개',
            '할 일 2개',
        ]);
        expect(report.screens.every(({ untried }) => untried === 0)).toBe(true);
        expect(await readdir(path.join(folder, 'data/browser-qa-history'))).toHaveLength(1);
        expect(await readdir(path.join(folder, 'app/.ade'))).toEqual(['browser-qa']);
    });

    const broken: readonly (readonly [string, Mistakes, string, readonly string[]])[] = [
        ['a failing deletion', { crashes: true }, 'server-error', ['추가', '첫 할 일 삭제']],
        ['an entry that is not stored', { forgets: true }, 'list-stored', ['추가']],
        ['a double click', { repeats: true }, 'one-per-entry', ['빠르게 두 번 추가']],
    ];
    for (const [name, mistakes, invariant, steps] of broken)
        test(`BROWSER-QA-10 finds ${name} and the way to it`, async () => {
            const { ended, report } = await against(mistakes);
            expect(ended.code).toBe(1);
            expect(report.verdict).toBe('failed');
            const found = report.findings.filter((finding) => finding.invariant === invariant);
            expect(found.length).toBeGreaterThan(0);
            expect(found.every(({ status }) => status === 'reproduced')).toBe(true);
            const ways = found.map(({ actions }) => actions.map(({ id }) => id));
            expect(ways).toContainEqual(steps);
            expect(found[0]?.capture).toMatch(/^finding-\d+\.(?:webp|png)$/u);
            // What the page showed stays out of the log.
            expect(ended.stdout).not.toContain('화면의 할 일');
        });

    test('BROWSER-QA-10 tells a run that could not find out from a passed one', async () => {
        const app = await startTodo();
        const { origin } = new URL(app.url);
        await app.close();
        const ended = await explore(origin + '/todos');
        expect(ended.code).toBe(2);
        expect(await reportOf(ended)).toMatchObject({ verdict: 'incomplete', performed: 0 });
    });
});

test('BROWSER-QA-12 leaves the other commands as they were', async () => {
    const [explored, run] = await Promise.all([
        ade('explore', '--help'),
        ade('qa', 'run', '--help'),
    ]);
    for (const option of ['--profile', '--strategy', '--allow-local', '--max-actions', '--no-ai'])
        expect(explored.stdout).toContain(option);
    for (const option of ['--ai', '--only', '--workers', '--agent', '--isolated'])
        expect(run.stdout).toContain(option);
});
