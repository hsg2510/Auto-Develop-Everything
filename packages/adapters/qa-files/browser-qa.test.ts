import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ExploreReport } from '@ade/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BrowserQaFiles } from './index.js';

let folder = '';
let project = '';
let code = '';
let data = '';
beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'ade-browser-qa-test-'));
    project = path.join(folder, 'app');
    code = path.join(project, '.ade/browser-qa');
    data = path.join(folder, 'data');
    await mkdir(path.join(code, 'lib'), { recursive: true });
    await writeFile(path.join(code, 'index.mjs'), 'export default 1;');
    await writeFile(path.join(code, 'lib/a.mjs'), 'export const a = 1;');
    await writeFile(path.join(code, '.env'), 'SECRET=1');
});
afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
});
async function names(place: string): Promise<readonly string[]> {
    const all = await readdir(place, { recursive: true });
    return all.toSorted((one, other) => (one < other ? -1 : 1));
}

describe('the code of a project', () => {
    it('BROWSER-QA-09 runs as it was at the start', async () => {
        const sealed = await new BrowserQaFiles(data).seal(project);
        await writeFile(path.join(code, 'index.mjs'), 'changed');
        expect(await names(sealed.folder)).toEqual(['index.mjs', 'lib', 'lib/a.mjs']);
        expect(await readFile(path.join(sealed.folder, 'index.mjs'), 'utf8')).toContain('1');
        await sealed.close();
        await expect(readdir(sealed.folder)).rejects.toThrow('ENOENT');
    });
    it('BROWSER-QA-09 is refused behind a link', async () => {
        const files = new BrowserQaFiles(data);
        await symlink(path.join(folder, 'other.mjs'), path.join(code, 'lib/b.mjs'));
        await expect(files.seal(project)).rejects.toThrow('Browser QA linked elsewhere');
        await rm(code, { recursive: true });
        await symlink(folder, code);
        await expect(files.seal(project)).rejects.toThrow('Browser QA linked elsewhere');
    });
    it('BROWSER-QA-09 has to exist', async () => {
        const files = new BrowserQaFiles(data);
        await rm(path.join(code, 'index.mjs'));
        await expect(files.seal(project)).rejects.toThrow('Browser QA missing');
        await rm(code, { recursive: true });
        await expect(files.seal(project)).rejects.toThrow('Browser QA missing');
        await expect(files.seal(folder + '/none')).rejects.toThrow('Project folder not found');
    });
});

describe('what a run leaves behind', () => {
    const history = { version: 1, tries: [{ key: 'a'.repeat(24), count: 2 }] } as const;
    it('BROWSER-QA-09 is a history for each project and target', async () => {
        const files = new BrowserQaFiles(data);
        const target = new URL('http://127.0.0.1:3000/todos');
        await files.remember({ project, target }, history);
        const read = (place: string, url: string) =>
            files.history({ project: place, target: new URL(url) });
        // A local app gets another port with every start.
        expect(await read(project, 'http://127.0.0.1:4000/')).toEqual(history);
        const none = { version: 1, tries: [] };
        expect(await read(project, 'https://test.example.com/')).toEqual(none);
        expect(await read(folder, 'http://127.0.0.1:3000/')).toEqual(none);
    });
    it('BROWSER-QA-09 starts again with a history that cannot be read', async () => {
        const files = new BrowserQaFiles(data);
        const scope = { project, target: new URL('http://127.0.0.1/') };
        await files.remember(scope, history);
        const place = path.join(data, 'browser-qa-history');
        const [name = ''] = await readdir(place);
        await writeFile(path.join(place, name), '{');
        expect(await files.history(scope)).toEqual({ version: 1, tries: [] });
    });
    it('BROWSER-QA-09 stays out of the code of the project', async () => {
        const before = await names(project);
        const files = new BrowserQaFiles(data);
        const report: ExploreReport = {
            version: 1,
            runId: 'run-1',
            origin: 'http://127.0.0.1:3000',
            seed: 7,
            startedAt: 1,
            finishedAt: 2,
            verdict: 'failed',
            stopReason: 'StepLimit',
            visits: 1,
            performed: 1,
            unavailable: 0,
            screens: [{ screen: '목록 | 1개', tried: 1, untried: 2 }],
            findings: [
                {
                    id: 'finding-1',
                    invariant: 'rule',
                    title: '규칙',
                    criterion: 'TODO-01',
                    status: 'reproduced',
                    reason: null,
                    start: '/todos',
                    actions: [{ id: '추가', steps: [{ kind: 'reload' }] }],
                    expected: '한 개',
                    actual: '<b>두 개</b>',
                    capture: await files.capture('run-1', 'finding-1', new Uint8Array(12)),
                },
            ],
            problems: [],
        };
        const written = await files.publish(report);
        expect(await names(path.join(data, 'browser-qa-runs/run-1'))).toEqual([
            'finding-1.png',
            'report.json',
            'report.md',
        ]);
        expect(await names(project)).toEqual(before);
        const text = await readFile(written[1]!, 'utf8');
        expect(text).toContain('2. 추가');
        expect(text).not.toContain('<b>');
        expect(text).toContain(String.raw`목록 \| 1개`);
    });
});
