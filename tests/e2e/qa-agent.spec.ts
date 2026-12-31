import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
    hostForChecks,
    hostForProviders,
} from '../../packages/adapters/qa-sandbox/testing/host.js';
import { startFlow, type FlowApp } from '../support/flow.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = path.join(root, 'apps/cli/dist/index.js');
const TOKEN = 'once-7Hq2vXw9Lk3';
const spec = (expected = '‘시작 시간’ 입력에 저장된 시간이 보인다.') => `---
id: FLOW
title: 발송 예약 보기
status: ready
route: /flow
roles: [guest]
code: [web/flow.ts, server/app.py]
---

# 발송 예약 보기

## 목적

운영자가 발송 시간을 확인한다.

## 인수 조건

### FLOW-01 저장된 시간이 화면에 보인다

- 검증: qa
- 위험: 높음
- 조작: \`/flow\`를 연다.
- 기대: ${expected}
- 기대: 저장된 요일과 시간으로 된 문장이 보인다.

### FLOW-02 바꾼 것이 없으면 저장할 수 없다

- 검증: qa
- 위험: 보통
- 조작: \`/flow\`를 열고 아무것도 바꾸지 않는다.
- 기대: ‘저장’ 버튼을 누를 수 없다.
`;

interface Ended {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
}
/** A project with its own server language, and the folder that holds its agent. */
class Consumer {
    readonly project: string;
    readonly home: string;
    readonly data: string;
    /** Everything that the commands have printed. */
    printed = '';
    constructor(
        folder: string,
        private readonly env: NodeJS.ProcessEnv = {}
    ) {
        this.project = path.join(folder, 'app');
        this.home = path.join(folder, 'agents');
        this.data = path.join(folder, 'data');
    }
    async create(): Promise<this> {
        await this.write('docs/specs/flow.md', spec());
        await this.write('web/flow.ts', 'export const label = "시작 시간";\n');
        await this.write('server/app.py', '@app.get("/api/schedule")\ndef schedule(): ...\n');
        await this.write(
            'tests/test_schedule.py',
            'def test_start():\n    assert start == "09:30"\n'
        );
        return this;
    }
    async write(file: string, text: string): Promise<void> {
        const target = path.join(this.project, file);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, text);
    }
    async draft(name: string, source: string, change = (text: string) => text): Promise<void> {
        const text = await readFile(path.join(root, 'tests/support/qa-agent', source), 'utf8');
        const [agent] = await readdir(this.home);
        await writeFile(path.join(this.home, agent ?? '', 'draft', name), change(text));
    }
    ade(...args: readonly string[]): Promise<Ended> {
        const options = ['--data-dir', this.data, '--progress', ...args];
        const env = { ...process.env, ADE_QA_HOME: this.home, ...this.env };
        return new Promise((resolve) => {
            const child = execFile(
                process.execPath,
                [cli, ...options],
                { cwd: path.dirname(this.project), env },
                (_error, stdout, stderr) => {
                    this.printed += stdout + stderr;
                    resolve({ code: child.exitCode ?? -1, stdout, stderr });
                }
            );
        });
    }
    async code(...args: readonly string[]): Promise<number> {
        const { code } = await this.ade(...args);
        return code;
    }
    run(app: FlowApp): Promise<Ended> {
        return this.ade('qa', 'run', '--project', this.project, app.entry, '--agent');
    }
    async files(folder: string): Promise<Record<string, string>> {
        const entries = await readdir(folder, { recursive: true, withFileTypes: true });
        const texts = entries
            .filter((entry) => entry.isFile())
            .map(async (entry): Promise<[string, string]> => {
                const file = path.join(entry.parentPath, entry.name);
                return [path.relative(folder, file), await readFile(file, 'latin1')];
            });
        return Object.fromEntries(await Promise.all(texts));
    }
}
const read = (ended: Ended): Record<string, unknown> =>
    JSON.parse(ended.stdout) as Record<string, unknown>;

// What happens on such a computer instead is in qa-sandbox.spec.ts.
test.skip(hostForChecks() !== 'works', 'This computer cannot confine generated code');
let app: FlowApp;
let folder: string;
test.beforeEach(async () => {
    app = await startFlow(TOKEN);
    // Git ignores the results of tests, and an agent reads nothing that Git ignores.
    folder = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade qa agent ')));
});
test.afterEach(async () => {
    await app.close();
    await rm(folder, { recursive: true, force: true });
});

test('QA-AGENT-24 QA-AGENT-17 builds an agent, notices defects and keeps up with the project', async () => {
    const consumer = await new Consumer(folder).create();
    const { project } = consumer;
    const before = await consumer.files(project);
    const setup = await consumer.ade('qa', 'setup', '--project', project);
    expect(setup.code).toBe(0);
    expect(read(setup)).toMatchObject({ coverage: { uncovered: ['FLOW-01', 'FLOW-02'] } });
    // Nothing has been written yet, so nothing may look as if it had passed.
    const early = await consumer.run(app);
    expect(early.code).toBe(1);

    await consumer.draft('lib/time.mjs', 'time.txt');
    await consumer.draft('checks/schedule-shown.mjs', 'schedule-shown.txt');
    expect(await consumer.code('qa', 'validate', '--project', project)).toBe(0);
    const validated = await consumer.ade('qa', 'validate', '--project', project, app.entry);
    expect(validated.stderr).toContain('전용 검사를 등록했습니다');
    expect(read(validated)).toMatchObject({ proven: ['schedule-shown'], problems: [] });

    const right = await consumer.run(app);
    expect(read(right)).toMatchObject({ verdict: 'passed', ready: true });
    expect(right.code).toBe(0);
    const [report] = read(right)['files'] as string[];
    expect(report?.startsWith(path.join(consumer.data, 'qa'))).toBe(true);

    app.mistakes.shifts = true;
    const wrong = await consumer.run(app);
    expect(read(wrong)).toMatchObject({ verdict: 'failed', results: { failed: 1 } });
    expect(wrong.stderr).toContain('FLOW-01 기대 09:30 / 실제 00:00');
    expect(wrong.code).toBe(1);
    app.mistakes.shifts = false;
    app.mistakes.enables = true;
    const enabled = await consumer.run(app);
    expect(enabled.stderr).toContain('FLOW-02');
    app.mistakes.enables = false;
    expect(await consumer.files(project)).toEqual(before);

    await consumer.write('web/flow.ts', 'export const label = "시작 시간"; // moved\n');
    const sync = await consumer.ade('qa', 'sync', '--project', project);
    expect(sync.code).toBe(1);
    expect(read(sync)).toMatchObject({ changes: { reprove: ['schedule-shown'], rewrite: [] } });
    expect(sync.stderr).toContain('AI 없이 다시 입증');
    expect(read(await consumer.run(app))).toMatchObject({ verdict: 'passed' });
    expect(await consumer.code('qa', 'sync', '--project', project)).toBe(0);

    await consumer.write('docs/specs/flow.md', spec('‘시작 시간’ 입력에 시와 분이 보인다.'));
    const stale = await consumer.run(app);
    expect(read(stale)).toMatchObject({ verdict: 'incomplete', results: { stale: 1 } });
    expect(stale.code).toBe(1);

    expect(app.requests.join('\n')).not.toContain(TOKEN);
    expect(consumer.printed).not.toContain(TOKEN);
    for (const place of [consumer.home, consumer.data, project])
        expect(JSON.stringify(await consumer.files(place))).not.toContain(TOKEN);
});
test('QA-AGENT-05 QA-AGENT-07 a weaker check does not replace the one in use', async () => {
    const consumer = await new Consumer(folder).create();
    const { project } = consumer;
    await consumer.ade('qa', 'setup', '--project', project);
    await consumer.draft('lib/time.mjs', 'time.txt');
    await consumer.draft('checks/schedule-shown.mjs', 'schedule-shown.txt');
    const first = await consumer.ade('qa', 'validate', '--project', project, app.entry);
    const { registered } = read(first);
    expect(registered).not.toBeNull();
    // It repeats what the page shows instead of asking the service.
    await consumer.draft('checks/schedule-shown.mjs', 'schedule-shown.txt', (text) =>
        text.replace('saved: body.start', 'saved: input.value')
    );
    const second = await consumer.ade('qa', 'validate', '--project', project, app.entry);
    expect(second.code).toBe(1);
    expect(second.stderr).toContain('결함 ‘화면이 다른 시간을 받음’을 놓쳤습니다');
    expect(read(second)).toMatchObject({ registered: null });
    expect(read(await consumer.run(app))).toMatchObject({ verdict: 'passed', agent: registered });
});
test('QA-AGENT-23 options of the agent do not mix with an ordinary run', async () => {
    const consumer = await new Consumer(folder).create();
    const run = ['qa', 'run', '--project', consumer.project, app.entry];
    const both = await consumer.ade(...run, '--agent', '--ai');
    expect(both.code).toBe(1);
    expect(both.stderr).toContain('AI 없이');
    expect(await consumer.code(...run, '--agent-name', 'flow')).toBe(1);
    const usual = read(await consumer.ade(...run));
    expect(usual).toHaveProperty('bugFiles');
    expect(usual).not.toHaveProperty('mode');
});

const compiler = spawnSync('/usr/bin/cc', ['--version']).status === 0;
function bytes(answer: object): string {
    const printed = { type: 'result', is_error: false, structured_output: answer };
    return [...Buffer.from(JSON.stringify(printed))].join(',');
}
/** A program in place of the provider. It answers the first question and every later one. */
async function provider(folder: string, first: object, later: object): Promise<NodeJS.ProcessEnv> {
    await mkdir(folder, { recursive: true });
    const source = String.raw`#include <stdio.h>
#include <string.h>
static const char first[] = {${bytes(first)},0}, later[] = {${bytes(later)},0};
static char text[1 << 20];
int main(void) {
    size_t size = fread(text, 1, sizeof text - 1, stdin);
    text[size] = 0;
    puts(strstr(text, "\"objections\":[]") ? first : later);
    return 0;
}
`;
    await writeFile(path.join(folder, 'claude.c'), source);
    execFileSync('/usr/bin/cc', ['-o', 'claude', 'claude.c'], { cwd: folder });
    return {
        PATH: folder + path.delimiter + (process.env['PATH'] ?? ''),
        CLAUDE_CODE_OAUTH_TOKEN: 'not-a-token',
        ADE_AI_PROVIDER: 'claude',
    };
}
function sourceOf(name: string): Promise<string> {
    return readFile(path.join(root, 'tests/support/qa-agent', name + '.txt'), 'utf8');
}
async function texts() {
    return [
        { path: 'lib/time.mjs', content: await sourceOf('time') },
        { path: 'checks/schedule-shown.mjs', content: await sourceOf('schedule-shown') },
    ];
}
test.describe('with a stand-in for the provider', () => {
    test.skip(!compiler, 'The stand-in has to be a program of its own');
    test.skip(hostForProviders() !== 'works', 'This computer cannot confine a provider');
    const nothing = { excluded: [], defects: [] };

    test('QA-AGENT-19 corrects a refused check and registers it', async () => {
        const files = await texts();
        const weak = files.map((file) => ({
            ...file,
            content: file.content.replace('saved: body.start', 'saved: input.value'),
        }));
        const env = await provider(
            path.join(folder, 'bin'),
            { files: weak, ...nothing },
            { files, ...nothing }
        );
        const consumer = await new Consumer(folder, env).create();
        const before = await consumer.files(consumer.project);
        const written = await consumer.ade(
            'qa',
            'setup',
            '--project',
            consumer.project,
            app.entry,
            '--ai'
        );
        expect(written.stderr).toContain('FLOW 검사 작성 2회째');
        expect(read(written)).toMatchObject({ proven: ['schedule-shown'], problems: [] });
        expect(written.code).toBe(0);
        expect(read(await consumer.run(app))).toMatchObject({ verdict: 'passed' });
        expect(await consumer.files(consumer.project)).toEqual(before);
        expect(consumer.printed).not.toContain(TOKEN);
    });
    const sentence = '‘시작 시간’ 입력에 시와 분이 보인다.';
    const third = `
### FLOW-03 요일이 보인다

- 검증: qa
- 위험: 보통
- 조작: \`/flow\`를 연다.
- 기대: 저장된 요일이 보인다.
`;
    for (const [name, document, complaint] of [
        ['misses a defect', spec(sentence), '놓쳤습니다'],
        ['says nothing about a criterion', spec() + third, 'FLOW-03: 검사가 없습니다'],
    ] as const)
        test(`QA-AGENT-19 QA-AGENT-07 fails and keeps the version in use when the author ${name}`, async () => {
            // It reads the new sentence, but compares the page with itself.
            const careless = (text: string) =>
                text
                    .replace('‘시작 시간’ 입력에 저장된 시간이 보인다', sentence)
                    .replace('saved: body.start', 'saved: input.value');
            const files = await texts();
            const missed = files.map((file) => ({ ...file, content: careless(file.content) }));
            const answer = { files: document.includes(sentence) ? missed : [], ...nothing };
            const env = await provider(path.join(folder, 'bin'), answer, answer);
            const consumer = await new Consumer(folder, env).create();
            const { project } = consumer;
            await consumer.ade('qa', 'setup', '--project', project);
            await consumer.draft('lib/time.mjs', 'time.txt');
            await consumer.draft('checks/schedule-shown.mjs', 'schedule-shown.txt');
            await consumer.ade('qa', 'validate', '--project', project, app.entry);
            const [agent] = await readdir(consumer.home);
            const current = path.join(consumer.home, agent ?? '', 'current.json');
            const before = await readFile(current, 'utf8');
            await consumer.write('docs/specs/flow.md', document);
            const failed = await consumer.ade(
                'qa',
                'sync',
                '--project',
                project,
                app.entry,
                '--ai'
            );
            expect(failed.stderr).toContain('FLOW 검사 작성 3회째');
            expect(failed.stderr).toContain(complaint);
            expect(failed.code).toBe(1);
            expect(read(failed)).toMatchObject({ registered: null });
            expect(await readFile(current, 'utf8')).toBe(before);
        });
});
