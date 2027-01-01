import { execFile, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { hostForChecks } from '../../packages/adapters/qa-sandbox/testing/host.js';
import { startFlow, type FlowApp } from '../support/flow.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = path.join(root, 'apps/cli/dist/index.js');
const TOKEN = 'once-9Kd4sTq1Zp8';
const spec = (sentence = '‘시작 시간’ 입력에 저장된 시간이 보인다.') => `---
id: FLOW
title: 발송 예약 보기
status: ready
route: /flow
roles: [guest]
code: [web/flow.ts]
---

# 발송 예약 보기

## 목적

운영자가 발송 시간을 확인한다.

## 인수 조건

### FLOW-01 저장된 시간이 화면에 보인다

- 검증: qa
- 위험: 높음
- 조작: \`/flow\`를 연다.
- 기대: ${sentence}
- 기대: 저장된 요일과 시간으로 된 문장이 보인다.

### FLOW-02 바꾼 것이 없으면 저장할 수 없다

- 검증: qa
- 위험: 보통
- 조작: \`/flow\`를 열고 아무것도 바꾸지 않는다.
- 기대: ‘저장’ 버튼을 누를 수 없다.
`;
// What happens on such a computer instead is in qa-sandbox.spec.ts.
test.skip(hostForChecks() !== 'works', 'This computer cannot confine generated code');
let app: FlowApp;
let base: string;
let printed = '';
test.beforeEach(async () => {
    app = await startFlow(TOKEN);
    printed = '';
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade project ')));
});
test.afterEach(async () => {
    await app.close();
    await rm(base, { recursive: true, force: true });
});

function git(cwd: string, ...args: readonly string[]): string {
    const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.test'];
    return execFileSync('git', [...who, ...args], { cwd, encoding: 'utf8' });
}
interface Ended {
    readonly code: number;
    readonly stderr: string;
    readonly value: Record<string, unknown>;
}
/** One computer has one folder for ADE. */
function ade(home: string, project: string, ...args: readonly string[]): Promise<Ended> {
    const env: NodeJS.ProcessEnv = { ...process.env, ADE_HOME: path.join(base, home) };
    delete env['ADE_QA_HOME'];
    return new Promise((resolve) => {
        const child = execFile(
            process.execPath,
            [cli, ...args],
            { cwd: project, env },
            (...all) => {
                const [, stdout, stderr] = all;
                printed += stdout + stderr;
                const value = (stdout === '' ? {} : JSON.parse(stdout)) as Record<string, unknown>;
                resolve({ code: child.exitCode ?? -1, stderr, value });
            }
        );
    });
}
async function write(project: string, name: string, text: string): Promise<void> {
    await mkdir(path.dirname(path.join(project, name)), { recursive: true });
    await writeFile(path.join(project, name), text);
}
async function modules(project: string): Promise<void> {
    for (const [name, source] of [
        ['lib/time.mjs', 'time.txt'],
        ['checks/schedule-shown.mjs', 'schedule-shown.txt'],
    ] as const) {
        const text = await readFile(path.join(root, 'tests/support/qa-agent', source), 'utf8');
        await write(project, name, text);
    }
}
const rules =
    '*\n!/.gitignore\n!/config.json\n!/qa/\n!/qa/agent.json\n!/qa/checks/\n!/qa/checks/schedule-shown.mjs\n!/qa/lib/\n!/qa/lib/time.mjs\n';
/** A project that has shared its checks, and a clone of it on another computer. */
async function shared(): Promise<{ readonly origin: string; readonly clone: string }> {
    const origin = path.join(base, 'origin');
    await write(origin, 'docs/specs/flow.md', spec());
    await write(origin, 'web/flow.ts', 'export const label = "시작 시간";\n');
    await write(origin, 'tests/test_schedule.py', 'def test():\n    assert start == "09:30"\n');
    const config = { ade: { version: '0.7.0', sha256: 'a'.repeat(64) } };
    await write(origin, '.ade/config.json', JSON.stringify(config));
    await write(origin, '.ade/.gitignore', rules);
    await write(origin, '.ade/qa/agent.json', '{"version":1,"excluded":[],"defects":[]}');
    await modules(path.join(origin, '.ade/qa'));
    git(origin, 'init', '-q');
    git(origin, 'add', '.');
    git(origin, 'commit', '-qm', 'app');
    const clone = path.join(base, 'clone');
    git(base, 'clone', '-q', origin, clone);
    return { origin, clone };
}

test('schedule example uses only explicitly allowed actions and detects a mismatch without saving', async () => {
    const { clone } = await shared();
    const code = await readFile(path.join(root, 'examples/schedule/browser-qa/index.mjs'), 'utf8');
    await write(clone, '.ade/browser-qa/index.mjs', code);
    const explore = () =>
        ade(
            'home',
            clone,
            '--data-dir',
            path.join(base, 'reports'),
            'qa',
            'explore',
            app.entry,
            '--seed',
            '7',
            '--max-steps',
            '3'
        );
    const result = await explore();
    expect(result).toMatchObject({
        code: 0,
        value: { mode: 'explore', verdict: 'passed', performed: 3 },
    });
    app.mistakes.shifts = true;
    const failed = await explore();
    expect(failed).toMatchObject({
        code: 1,
        value: {
            verdict: 'failed',
            findings: [{ invariant: 'stored-time', status: 'reproduced' }],
        },
    });
    expect(printed).not.toContain(TOKEN);
    expect(git(clone, 'status', '--porcelain')).toBe('');
});

test('BROWSER-QA-02 the schedule example uses prior choices only when history is enabled', async () => {
    const { clone } = await shared();
    const code = await readFile(path.join(root, 'examples/schedule/browser-qa/index.mjs'), 'utf8');
    await write(clone, '.ade/browser-qa/index.mjs', code);
    const data = path.join(base, 'reports');
    const history = path.join(data, 'browser-qa-history');
    const run = (...flags: string[]) =>
        ade(
            'home',
            clone,
            '--data-dir',
            data,
            'qa',
            'explore',
            app.entry,
            '--max-steps',
            '1',
            '--seed',
            '7',
            ...flags
        );
    for (let round = 1; round <= 3; round++) {
        expect(await run()).toMatchObject({ code: 0, value: { performed: 1, verdict: 'passed' } });
        const names = await readdir(history);
        expect(names).toHaveLength(1);
        const file = path.join(history, names[0]!);
        const saved = await readFile(file, 'utf8');
        const records = JSON.parse(saved) as { tries: { key: string; count: number }[] };
        expect(new Set(records.tries.map(({ key }) => key)).size).toBe(round);
        expect(records.tries.every(({ count }) => count === 1)).toBe(true);
        expect(saved).not.toMatch(/schedule|phone|desktop|refresh/u);
        if (round === 1) {
            expect(await run('--no-history')).toMatchObject({ code: 0 });
            expect(await readFile(file, 'utf8')).toBe(saved);
        }
    }
    expect(printed).not.toContain(TOKEN);
});

test('QA-CHECK-13 development E2E runs only registered checks and exposes pending CI work', async () => {
    const { clone } = await shared();
    const run = (...args: string[]) => ade('home', clone, ...args);
    const check = () => run('qa', 'check', '--development');
    const text =
        spec().replaceAll('검증: qa', '검증: e2e') +
        `
### FLOW-03 다른 브라우저의 상태

- 검증: qa
- 위험: 보통
- 조작: 화면을 다시 연다.
- 기대: 바뀐 시간이 보인다.
`;
    await write(clone, 'docs/specs/flow.md', text);
    await write(
        clone,
        '.ade/browser-qa/index.mjs',
        'throw new Error("must not run in development")'
    );
    expect(await check()).toMatchObject({
        code: 1,
        value: { blockers: [{ kind: 'missing-test' }, { kind: 'missing-test' }] },
    });
    const first = await run('project', 'e2e', app.entry);
    expect(first).toMatchObject({
        code: 0,
        value: {
            mode: 'e2e',
            verdict: 'passed',
            partial: false,
            coverage: { deferred: ['FLOW-03'], uncovered: [] },
        },
    });
    expect(await run('qa', 'sync', '--e2e')).toMatchObject({
        code: 0,
        value: { current: true, changes: { deferred: ['FLOW-03'] } },
    });
    expect(await run('qa', 'sync')).toMatchObject({
        code: 1,
        value: { current: false, changes: { uncovered: ['FLOW-03'] } },
    });
    const requests = app.requests.length;
    expect(await check()).toMatchObject({
        code: 0,
        value: {
            scope: 'development',
            ready: true,
            deferred: [{ id: 'FLOW-03' }],
            counts: { tested: 2, verified: 0 },
        },
    });
    expect(await run('qa', 'check')).toMatchObject({
        code: 1,
        value: { blockers: [{ kind: 'unverified', id: 'FLOW-03' }], counts: { tested: 2 } },
    });
    expect(app.requests.length).toBe(requests);
    app.mistakes.shifts = true;
    expect(await run('project', 'e2e', app.entry)).toMatchObject({
        code: 1,
        value: { verdict: 'failed' },
    });
    await write(clone, 'web/flow.ts', '// changed');
    expect(await check()).toMatchObject({ code: 1 });
    git(clone, 'checkout', '--', 'web/flow.ts');
    await write(clone, '.ade/qa/lib/time.mjs', '// changed');
    expect(await check()).toMatchObject({ code: 1 });
    expect(await run('qa', 'sync', '--e2e', app.entry)).toMatchObject({
        code: 1,
        value: { current: false, problems: [{ check: '.ade/qa' }] },
    });
    expect(printed).not.toContain(TOKEN);
});

test('QA-CHECK-13 the same named registration feeds both gates and the code map', async () => {
    const { clone } = await shared();
    const where = ['--agent-home', path.join(base, 'custom'), '--agent-name', 'demo'];
    const run = (...args: string[]) => ade('home', clone, ...args, ...where);
    await write(clone, 'docs/specs/flow.md', spec().replaceAll('검증: qa', '검증: e2e'));
    expect(await run('project', 'e2e', app.entry)).toMatchObject({ code: 0 });
    expect(await run('qa', 'sync', '--e2e')).toMatchObject({ code: 0 });
    expect(await run('qa', 'check', '--development')).toMatchObject({ code: 0 });
    expect(await run('qa', 'check')).toMatchObject({ code: 0 });
    expect(await ade('home', clone, 'qa', 'check', '--development')).toMatchObject({ code: 1 });
    execFileSync(process.execPath, [cli, 'code-map', '--development', ...where], {
        cwd: clone,
        env: { ...process.env, ADE_HOME: path.join(base, 'home') },
    });
    expect(await readFile(path.join(clone, 'docs/code-map.html'), 'utf8')).toContain(
        'schedule-shown.mjs'
    );
});

test('ADE-PROJECT-14 proves, registers and runs the checks of a fresh clone', async () => {
    const { origin, clone } = await shared();
    const qa = (...args: readonly string[]) => ade('home', clone, 'project', 'qa', ...args);
    const early = await ade('home', clone, 'qa', 'run', app.entry, '--agent');
    expect(early.code).toBe(1);
    expect(early.stderr).toContain('ade project qa');

    const first = await qa(app.entry);
    expect(first.stderr).toContain('확인하고 등록했습니다');
    expect(first).toMatchObject({ code: 0, value: { verdict: 'passed', ready: true } });
    const second = await qa(app.entry);
    expect(second).toMatchObject({ code: 0, value: { enrolled: null, verdict: 'passed' } });
    expect(second.value['agent']).toBe(first.value['enrolled']);
    app.mistakes.shifts = true;
    expect(await qa(app.entry)).toMatchObject({ code: 1, value: { verdict: 'failed' } });
    app.mistakes.shifts = false;

    await write(clone, 'web/flow.ts', 'export const label = "시작 시간"; // moved\n');
    expect(await qa(app.entry)).toMatchObject({ code: 0, value: { verdict: 'passed' } });
    git(clone, 'checkout', '-q', '.');
    expect(git(clone, 'status', '--porcelain', '--ignored')).toBe('');

    // A weaker check comes in through Git. The registered one stays in use.
    const check = '.ade/qa/checks/schedule-shown.mjs';
    const text = await readFile(path.join(origin, check), 'utf8');
    await write(origin, check, text.replace('saved: body.start', 'saved: input.value'));
    git(origin, 'commit', '-qam', 'weaker');
    git(clone, 'pull', '-q');
    const weaker = await qa(app.entry);
    expect(weaker).toMatchObject({ code: 1, value: { registered: null } });
    expect(weaker.stderr).toContain('놓쳤습니다');
    const usual = await ade('home', clone, 'qa', 'run', app.entry, '--agent');
    expect(usual.stderr).toContain('원본보다 오래됐습니다');
    expect(usual.value).toMatchObject({ agent: first.value['enrolled'], verdict: 'passed' });

    await write(origin, check, text);
    await write(origin, 'docs/specs/flow.md', spec('‘시작 시간’ 입력에 시와 분이 보인다.'));
    git(origin, 'commit', '-qam', 'document');
    git(clone, 'pull', '-q');
    expect(await qa(app.entry)).toMatchObject({ code: 1, value: { verdict: 'incomplete' } });

    expect(printed).not.toContain(TOKEN);
    for (const name of await readdir(path.join(base, 'home'), { recursive: true })) {
        const file = await readFile(path.join(base, 'home', name), 'latin1').catch(() => '');
        expect(file).not.toContain(TOKEN);
    }
});
test('ADE-PROJECT-13 ADE-PROJECT-15 saves a check that was improved in the draft', async () => {
    const { clone } = await shared();
    const run = (...args: readonly string[]) => ade('home', clone, ...args);
    expect(await run('project', 'qa', app.entry)).toMatchObject({ code: 0 });
    const { value } = await run('project', 'status');
    const { paths } = value as { paths: { draft: string } };
    const own = path.join(paths.draft, 'checks/schedule-shown.mjs');
    await writeFile(own, (await readFile(own, 'utf8')) + '// improved\n');
    // Git still has the earlier check, and that one is run.
    expect(await run('project', 'qa', app.entry)).toMatchObject({ code: 0 });
    expect(await readFile(own, 'utf8')).toContain('// improved');
    expect(await run('qa', 'validate', app.entry)).toMatchObject({ code: 0 });
    const refused = await run('project', 'qa', app.entry);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('ade project save');
    expect(await run('project', 'save')).toMatchObject({ code: 0, value: { ignored: [] } });
    expect(git(clone, 'status', '--porcelain')).toBe(' M .ade/qa/checks/schedule-shown.mjs\n');
    expect(await run('project', 'qa', app.entry)).toMatchObject({ code: 0 });
});
test('ADE-PROJECT-16 starts the app of the project without showing its address', async () => {
    const { clone } = await shared();
    const source = `import { writeFileSync } from 'node:fs';
writeFileSync(process.env.ADE_APP_DIR + '/data', 'x');
console.log(JSON.stringify({ url: ${JSON.stringify(app.entry)} }));
setInterval(() => {}, 1000);
`;
    await write(clone, 'scripts/app.mjs', source);
    const file = '.ade/config.json';
    const config = JSON.parse(await readFile(path.join(clone, file), 'utf8')) as object;
    const command = ['node', 'scripts/app.mjs'];
    await write(clone, file, JSON.stringify({ ...config, app: { command } }));
    const ended = await ade('home', clone, '--progress', 'project', 'qa');
    expect(ended).toMatchObject({ code: 0, value: { verdict: 'passed' } });
    expect(printed).not.toContain(TOKEN);
});
