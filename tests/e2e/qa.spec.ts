import { execFile } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { createQaAgent } from '@ade/bootstrap';
import {
    gateSchema,
    qaRequestSchema,
    type QaCheck,
    type QaConclusion,
    type QaStep,
} from '@ade/contracts';
import type { QaAdvisorPort } from '@ade/ports';
import { startTodo } from '../support/todo.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = path.join(root, 'apps/cli/dist/index.js');
const runner = path.join(root, 'node_modules/@playwright/test/cli.js');
const template = path.join(root, '.agents/skills/ade-develop/assets/spec-template.md');

interface Ended {
    readonly code: number;
    readonly stdout: string;
}
function node(args: readonly string[], cwd: string): Promise<Ended> {
    // The inner test runner must not take itself for a worker of this one.
    const own = Object.entries(process.env).filter(
        ([name]) => name === 'PLAYWRIGHT_BROWSERS_PATH' || !/^(?:PW|TEST_|PLAYWRIGHT_)/u.test(name)
    );
    return new Promise((resolve) => {
        const child = execFile(
            process.execPath,
            args,
            { cwd, env: Object.fromEntries(own) },
            (_error, stdout) => {
                resolve({ code: child.exitCode ?? -1, stdout });
            }
        );
    });
}

const title = { role: 'textbox', name: '제목' };
const add = { role: 'button', name: '추가' };
const list = { role: 'list', name: '할 일 목록' };
const long = '가'.repeat(80) + ' {{unique}}';
/** What a careful tester would do for each item of the template that no test proves. */
const work: Readonly<Record<string, { steps: QaStep[]; check: QaCheck }>> = {
    'TODO-ADD-03': {
        steps: [
            { kind: 'fill', target: title, value: '계란 {{unique}}' },
            { kind: 'click', target: add },
            { kind: 'reload' },
        ],
        check: { kind: 'text', text: '계란 {{unique}}', present: true },
    },
    'TODO-ADD-Q01': {
        steps: [
            { kind: 'fill', target: title, value: '우유 {{unique}}' },
            { kind: 'double-click', target: add },
        ],
        check: { kind: 'count', text: '우유 {{unique}}', count: 1 },
    },
    'TODO-ADD-Q02': {
        steps: [
            { kind: 'resize', screen: 'phone' },
            { kind: 'fill', target: title, value: long },
            { kind: 'click', target: add },
        ],
        check: { kind: 'text', text: long, present: true },
    },
    'TODO-ADD-04': {
        steps: [
            { kind: 'fill', target: title, value: '파 {{unique}}' },
            { kind: 'click', target: add },
            { kind: 'fill', target: title, value: '무 {{unique}}' },
            { kind: 'click', target: add },
            { kind: 'remember', target: list },
            { kind: 'reload' },
        ],
        check: { kind: 'same', target: list },
    },
};
/** No single text can show that an order was kept. */
const kept = `### TODO-ADD-04 새로고침해도 목록의 순서가 그대로다

- 검증: qa
- 전제: 할 일을 두 개 추가했다.
- 조작: 화면을 새로고침한다.
- 기대: ‘할 일 목록’의 내용과 순서가 새로고침하기 전과 같다.

`;
/** Claims a failure only after a claimed success was refused, as a model would. */
const tester: QaAdvisorPort = {
    next({ charter, history, objection }) {
        const task = work[charter.id];
        if (!task) return Promise.reject(new Error('Unexpected charter'));
        if (history.length === 0) return Promise.resolve({ kind: 'act', steps: task.steps });
        const conclusion: QaConclusion = {
            kind: 'conclude',
            verdict: objection === undefined ? 'passed' : 'failed',
            checks: [task.check],
            title: `${charter.title} — 지켜지지 않음`,
            expected: charter.expected.join(' '),
            actual: '화면이 명세와 다르다',
            severity: 'major',
            testLevel: 'e2e',
            testReason: '화면과 저장이 함께 움직인다',
        };
        return Promise.resolve(conclusion);
    },
    review: () => Promise.resolve({ supported: true, reason: '명세가 요구한다' }),
};

/** A project as the development skill leaves it before QA begins. */
async function createProject(folder: string, url: string): Promise<void> {
    const at = (...parts: readonly string[]) => path.join(folder, ...parts);
    await Promise.all(
        ['docs/specs', 'src/todos', 'tests'].map((d) => mkdir(at(d), { recursive: true }))
    );
    await cp(template, at('docs/specs/todo-add.md'));
    const text = await readFile(template, 'utf8');
    const files = {
        // Playwright empties `test-results` beside the nearest one, which must not be ours.
        'package.json': '{ "type": "module" }\n',
        'docs/specs/todo-add.md': text
            .replace('status: draft', 'status: ready')
            .replace('## 입력 규칙', kept + '## 입력 규칙'),
        'src/todos/add.ts': 'export {};\n',
        'src/todos/add.test.ts': `import { it } from 'vitest';\nit('TODO-ADD-02 쓸 수 없는 제목은 거부한다', () => {});\n`,
        'tests/add.spec.ts': `import { test } from '@playwright/test';\ntest('TODO-ADD-01 추가하면 보인다', () => {});\n`,
        'playwright.config.ts': `export default { testDir: 'tests', workers: 1, use: { baseURL: '${new URL(url).origin}' } };\n`,
    };
    await Promise.all(Object.entries(files).map(([name, data]) => writeFile(at(name), data)));
}
/** Turns the drafts of the reports into tests, which is where a developer would start. */
async function adoptDrafts(folder: string, bugFiles: readonly string[]): Promise<void> {
    for (const file of bugFiles) {
        const text = await readFile(path.join(folder, file), 'utf8');
        const [, draft] = /```ts\n([\s\S]*?)\n\s*```/u.exec(text) ?? [];
        if (draft === undefined) throw new Error('Report without a draft');
        const name = path.basename(file, '.md') + '.spec.ts';
        await writeFile(path.join(folder, 'tests', name), draft + '\n');
    }
}

test('ADE-PROJECT-28 QA-RUN-09 QA-CHECK-04 a bug that QA finds becomes a failing test, gets fixed, and closes', async ({}, info) => {
    const folder = info.outputPath('project');
    await using app = await disposable({ forgets: true, repeats: true, reorders: true });
    await createProject(folder, app.url);
    const agent = createQaAgent({ root: info.outputPath('data'), advisor: tester });
    const check = () => node([cli, 'qa', 'check', '--project', folder], root);
    const suite = () => node([runner, 'test', '--config', 'playwright.config.ts'], folder);
    const run = async (options: object = {}) => {
        const request = { url: app.url, project: folder, ai: true, ...options };
        const { report, bugFiles } = await agent.run.execute(qaRequestSchema.parse(request));
        return { ...report, bugFiles };
    };
    try {
        const before = await check();
        expect(before.code).toBe(1);
        expect(before.stdout).toContain('TODO-ADD-Q01');

        const first = await run();
        expect(first.outcomes.map(({ id, result }) => [id, result]).toSorted()).toEqual([
            ['TODO-ADD-03', 'bug'],
            ['TODO-ADD-04', 'bug'],
            ['TODO-ADD-Q01', 'bug'],
            ['TODO-ADD-Q02', 'passed'],
        ]);
        expect(first.bugs.map(({ status }) => status)).toEqual(['open', 'open', 'open']);

        await adoptDrafts(folder, first.bugFiles);
        const failing = await suite();
        expect(failing.stdout).toMatch(/3 failed/u);
        Object.assign(app.mistakes, { forgets: false, repeats: false, reorders: false });
        const passing = await suite();
        expect(passing.stdout).toMatch(/4 passed/u);

        const second = await run();
        expect(second.bugs.map(({ status }) => status)).toEqual(['closed', 'closed', 'closed']);
        expect(second.gate).toMatchObject({ ready: true, blockers: [] });
        const after = await check();
        expect(after).toMatchObject({ code: 0 });

        Object.assign(app.mistakes, { forgets: true });
        const id = first.bugs.find((bug) => bug.subjectId === 'TODO-ADD-03')?.id ?? '';
        const third = await run({ ai: false, only: [id] });
        expect(third.bugs).toMatchObject([{ id, status: 'open', reopened: 1 }]);
        expect(third.gate.ready).toBe(false);
    } finally {
        await agent.close();
    }
});
test('QA-CHECK-07 a vague sentence is shown but does not keep a project from being finished', async ({}, info) => {
    const folder = info.outputPath('project');
    await mkdir(path.join(folder, 'docs/specs'), { recursive: true });
    const text = await readFile(template, 'utf8');
    const vague = text.replace('화면을 새로고침한다.', '필요하면 화면을 새로고침한다.');
    await writeFile(path.join(folder, 'docs/specs/todo-add.md'), vague);
    const { code, stdout } = await node([cli, 'qa', 'check', '--project', folder], root);
    expect(code).toBe(0);
    const gate = gateSchema.parse(JSON.parse(stdout));
    expect(gate).toMatchObject({ ready: true, blockers: [] });
    expect(gate.warnings).toHaveLength(1);
    expect(gate.warnings[0]).toMatchObject({ file: 'docs/specs/todo-add.md' });
    expect(gate.warnings[0]?.message).toContain('‘필요하면’');
});
async function disposable(mistakes: Parameters<typeof startTodo>[0]) {
    const app = await startTodo(mistakes);
    return { ...app, [Symbol.asyncDispose]: () => app.close() };
}
