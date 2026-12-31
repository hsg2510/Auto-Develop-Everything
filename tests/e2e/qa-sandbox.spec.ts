import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
    hostForChecks,
    hostForProviders,
    withBrokenBubblewrap,
    type Command,
} from '../../packages/adapters/qa-sandbox/testing/host.js';
import { startFlow, type FlowApp } from '../support/flow.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = path.join(root, 'apps/cli/dist/index.js');
const spec = `---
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
- 기대: ‘시작 시간’ 입력에 저장된 시간이 보인다.
- 기대: 저장된 요일과 시간으로 된 문장이 보인다.

### FLOW-02 바꾼 것이 없으면 저장할 수 없다

- 검증: qa
- 위험: 보통
- 조작: \`/flow\`를 열고 아무것도 바꾸지 않는다.
- 기대: ‘저장’ 버튼을 누를 수 없다.
`;
let app: FlowApp;
let folder: string;
let project: string;
let agents: string;
test.beforeEach(async () => {
    app = await startFlow('once-3Rk8yBn5Wc1');
    folder = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade refusal ')));
    project = path.join(folder, 'app');
    agents = path.join(folder, 'agents');
    await mkdir(path.join(project, 'docs/specs'), { recursive: true });
    await mkdir(path.join(project, 'web'));
    await mkdir(path.join(project, 'tests'));
    await writeFile(path.join(project, 'docs/specs/flow.md'), spec);
    await writeFile(path.join(project, 'web/flow.ts'), 'export const label = "시작 시간";\n');
    // The check in tests/support takes one of its examples from here.
    const known = 'def test_start():\n    assert start == "09:30"\n';
    await writeFile(path.join(project, 'tests/test_schedule.py'), known);
});
test.afterEach(async () => {
    await app.close();
    await rm(folder, { recursive: true, force: true });
});

async function ended({ program, args, env }: Command) {
    // No provider may be reached with a real login, even if the refusal is missing.
    const safe = { ADE_AI_PROVIDER: 'claude', CLAUDE_CODE_OAUTH_TOKEN: 'not-a-token' };
    const child = spawn(program, args, {
        cwd: folder,
        env: {
            ...process.env,
            ADE_HOME: path.join(folder, 'home'),
            ADE_QA_HOME: agents,
            ...safe,
            ...env,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const all = [text(child.stdout), text(child.stderr), once(child, 'close')] as const;
    const [stdout, stderr] = await Promise.all(all);
    return { code: child.exitCode, stdout, stderr };
}
const qa = (command: string, ...rest: readonly string[]) => [
    cli,
    '--data-dir',
    path.join(folder, 'data'),
    'qa',
    command,
    '--project',
    project,
    ...rest,
];
const usual = (args: readonly string[]) => ended({ program: process.execPath, args, env: {} });
async function draft(): Promise<void> {
    expect(await usual(qa('setup'))).toMatchObject({ code: 0 });
    const [agent] = await readdir(agents);
    for (const [name, source] of [
        ['lib/time.mjs', 'time.txt'],
        ['checks/schedule-shown.mjs', 'schedule-shown.txt'],
    ] as const) {
        const module = await readFile(path.join(root, 'tests/support/qa-agent', source), 'utf8');
        await writeFile(path.join(agents, agent ?? '', 'draft', name), module);
    }
}

test('QA-AGENT-25 runs no generated code where Bubblewrap fails', async () => {
    await draft();
    // A computer that can confine them has registered the checks before.
    if (hostForChecks() === 'works')
        expect(await usual(qa('validate', app.entry))).toMatchObject({ code: 0 });
    const before = app.requests.length;
    const commands = [qa('validate'), qa('validate', app.entry)];
    if (hostForChecks() === 'works') commands.push(qa('run', app.entry, '--agent'));
    for (const args of commands) {
        const refused = await ended(withBrokenBubblewrap(folder, args));
        expect(refused.stderr).toContain('생성된 검사를 격리할 수 없어 실행하지 않았습니다');
        expect(refused).toMatchObject({ code: 1, stdout: '' });
    }
    expect(app.requests).toHaveLength(before);
});
test('QA-AGENT-25 AI-PROVIDER-18 asks no provider where Bubblewrap fails', async () => {
    const refused = await ended(withBrokenBubblewrap(folder, qa('setup', app.entry, '--ai')));
    expect(refused.stderr).toMatch(/격리할 수 없/u);
    expect(refused).toMatchObject({ code: 1, stdout: '' });
    expect(app.requests).toEqual([]);
});
test('AI-PROVIDER-18 asks no provider where only checks can be confined', async () => {
    const only = hostForChecks() === 'works' && hostForProviders() !== 'works';
    test.skip(!only, 'This computer treats both alike');
    const refused = await usual(qa('setup', app.entry, '--ai'));
    expect(refused.stderr).toContain('AI 실행 환경을 격리할 수 없습니다');
    expect(refused).toMatchObject({ code: 1, stdout: '' });
});
