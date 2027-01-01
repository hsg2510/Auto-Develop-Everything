import { execFileSync, spawnSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { breachSchema, browserQaCardSchema, exploreActionsSchema } from '@ade/contracts';
import { suggestedActions } from '@ade/quality';
import { expect, it } from 'vitest';

const cli = path.resolve('apps/cli/dist/index.js');
const commands = [cli, 'init', '--skip-install'];
const agents = [
    ['AGENTS.md', '.agents/skills/ade-develop'],
    ['CLAUDE.md', '.claude/skills/ade-develop'],
] as const;
async function project() {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'ade-workflow-'));
    return {
        cwd,
        init: (): unknown =>
            JSON.parse(execFileSync(process.execPath, commands, { cwd, encoding: 'utf8' })),
        [Symbol.asyncDispose]: () => rm(cwd, { recursive: true, force: true }),
    };
}

it('ADE-INIT-21 installs a complete IOD workflow and its references for each agent', async () => {
    await using env = await project();
    env.init();
    for (const [guide, folder] of agents) {
        const read = (file: string) => readFile(path.join(env.cwd, folder, file), 'utf8');
        const body = await read('SKILL.md');
        expect(await readFile(path.join(env.cwd, guide), 'utf8')).toContain('IOD');
        expect(body).toContain('assets/design-template.md');
        expect(body).toContain('references/gof.md');
        expect(body).toContain('ade code-map');
        const coding = body.split('## 3. 테스트와 구현')[1]?.split('## 4.')[0];
        expect(coding).toMatch(/status: ready.*ade qa sync --e2e.*ade project e2e/su);
        const finish = body.split('## 5. 개발 완료 확인')[1]?.split('## 6.')[0];
        expect(finish).toContain('ade qa check --development');
        expect(finish).toContain('deferred');
        expect(body).toContain('ade code-map --development');
        expect(await read('assets/design-template.md')).toContain('GoF');
        expect(await read('references/gof.md')).toContain('Strategy');
        const instructions = await read('references/qa.md');
        expect(instructions).toContain('(qa-agent.md)');
        const steps = instructions.split('## 고급 E2E의 실행 순서')[1]?.split('\n## ')[0];
        expect(steps).toContain('ade qa validate <주소>');
        expect(steps).toMatch(
            /`ade qa sync --e2e`.*`ade qa sync --e2e <주소>`.*`ade project save`.*`ade project e2e <주소>`.*`ade qa sync --e2e`/su
        );
        expect(await read('references/qa-agent.md')).toContain('ade qa validate');
    }
    expect(env.init()).toMatchObject({ created: [], updated: [] });
});

it('ADE-INIT-21 plans and authors E2E while coding in the repository and installed skills', async () => {
    await using env = await project();
    env.init();
    const installed = agents.map(([, folder]) => path.join(env.cwd, folder));
    for (const folder of ['.agents/skills/ade-develop', ...installed]) {
        const read = (name: string) => readFile(path.join(folder, name), 'utf8');
        const body = await read('SKILL.md');
        const [design, implementation] = body.split('## 3. 테스트와 구현');
        expect(design).toContain('references/qa.md#기능별-검증-설계');
        const coding = implementation?.split('## 4.')[0];
        expect(coding).toContain('개발 에이전트');
        expect(coding).toContain('references/qa.md#고급-e2e-작성과-갱신');
        expect(coding).toContain('references/browser-qa.md');
        expect(await read('assets/design-template.md')).toContain('E2E 계획');
        const guide = await read('references/qa.md');
        expect(guide).toContain('### 기능별 검증 설계');
        const authoring = guide.split('### 고급 E2E 작성과 갱신')[1]?.split('## 준비')[0];
        for (const field of ['tested', 'uncovered', 'covers', 'faults']) {
            expect(authoring).toContain(field);
        }
        expect(guide).toContain('ade project save');
    }
});

const wording = {
    '0.4.0':
        'docs/specs/의 명세를 먼저 확인하고 인수 조건 ID가 있는 테스트, 구현, 품질 검사, QA와 회귀 테스트 순으로 진행한다.',
    '0.10.0':
        'docs/specs/의 명세 → 인터페이스 설계(IOD)와 GoF 검토 → 인수 조건 ID가 있는 테스트와 구현 → 품질 검사 → QA → 회귀 테스트 → 코드 지도 갱신 순으로 진행한다.',
};
function previousGuide(folder: string, version: keyof typeof wording = '0.4.0') {
    return [
        '# 팀 규칙',
        '## ADE 개발 절차',
        '',
        '기능을 추가하거나 동작을 바꾸거나 버그를 고칠 때 [ade-develop](' +
            folder +
            '/SKILL.md)을 따른다.',
        wording[version],
        '프로젝트 테스트를 실행한 뒤 `ade qa check`로 남은 일을 확인한다. docs/qa/ 상태는 손으로 바꾸지 않는다.',
        '# 끝',
    ].join('\r\n');
}

it('ADE-INIT-22 upgrades released files and both guide blocks only after validating the whole tree', async () => {
    await using env = await project();
    const original = await readFile('tests/support/init/quality-review-v1.txt', 'utf8');
    const prior = original.replaceAll(/\r?\n/gu, '\r\n');
    const review = (folder: string) => path.join(env.cwd, folder, 'references/quality-review.md');
    for (const [guide, folder] of agents) {
        await mkdir(path.dirname(review(folder)), { recursive: true });
        await writeFile(review(folder), prior);
        await writeFile(path.join(env.cwd, guide), previousGuide(folder));
    }
    const custom = review(agents[1][1]);
    await writeFile(custom, prior + '수정');
    const failure = spawnSync(process.execPath, commands, { cwd: env.cwd, encoding: 'utf8' });
    expect(failure.status).toBe(1);
    expect(failure.stderr).toContain(agents[1][1]);
    expect(await readFile(custom, 'utf8')).toBe(prior + '수정');
    expect(await readFile(review(agents[0][1]), 'utf8')).toBe(prior);
    await writeFile(custom, prior);
    expect(env.init()).toHaveProperty(
        'updated',
        expect.arrayContaining(['AGENTS.md', 'CLAUDE.md'])
    );
    for (const [guide, folder] of agents) {
        const body = await readFile(path.join(env.cwd, guide), 'utf8');
        expect(body.split('## ADE 개발 절차')).toHaveLength(2);
        expect(body.startsWith('# 팀 규칙\r\n')).toBe(true);
        expect(body.endsWith('\r\n# 끝')).toBe(true);
        expect(body).toContain('IOD');
        const updated = await readFile(review(folder), 'utf8');
        expect(updated).not.toBe(prior);
        expect(updated).toContain('\r\n');
    }
    expect(env.init()).toMatchObject({ created: [], updated: [] });
});

it.each([
    ['qa', '0.4.0'],
    ['qa', '0.5.0'],
    ['qa-agent', '0.6.0'],
])('ADE-INIT-22 recognizes the guide %s of %s', async (name, version) => {
    await using env = await project();
    const guide = `references/${name}.md`;
    const original = await readFile(`tests/support/init/${name}-${version}.txt`, 'utf8');
    env.init();
    for (const [, folder] of agents) {
        const target = path.join(env.cwd, folder, guide);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, original);
    }
    expect(env.init()).toMatchObject({ updated: agents.map(([, folder]) => folder + '/' + guide) });
    expect(env.init()).toMatchObject({ updated: [], created: [] });
});

const released = [
    'SKILL',
    'assets/design-template',
    'assets/develop-template',
    'references/qa',
    'references/qa-agent',
    'references/quality-review',
    'references/spec-format',
];

it('ADE-INIT-22 upgrades an untouched 0.10.0 and keeps the rules and files of the team', async () => {
    await using env = await project();
    env.init();
    const team = '# 팀 규칙\n\n`ade qa run <주소> --ai`를 실행한다.\n';
    await writeFile(path.join(env.cwd, '.ade/develop.md'), team);
    for (const [guide, folder] of agents) {
        await writeFile(path.join(env.cwd, guide), previousGuide(folder, '0.10.0'));
        for (const name of released)
            await writeFile(
                path.join(env.cwd, folder, name + '.md'),
                await readFile(`tests/support/init/0.10.0/${name}.txt`, 'utf8')
            );
        await rm(path.join(env.cwd, folder, 'references/browser-qa.md'));
    }
    const edited = path.join(env.cwd, agents[1][1], 'references/qa.md');
    const original = await readFile(edited, 'utf8');
    await writeFile(edited, original + '팀에서 추가함\n');
    const failure = spawnSync(process.execPath, commands, { cwd: env.cwd, encoding: 'utf8' });
    expect(failure.status).toBe(1);
    expect(failure.stderr).toContain(agents[1][1] + '/references/qa.md');
    expect(await readFile(path.join(env.cwd, 'AGENTS.md'), 'utf8')).not.toContain('--development');
    await writeFile(edited, original);
    const result = env.init();
    for (const [guide, folder] of agents) {
        const files = released.map((name) => `${folder}/${name}.md`);
        expect(result).toHaveProperty('updated', expect.arrayContaining([guide, ...files]));
        expect(result).toHaveProperty(
            'created',
            expect.arrayContaining([folder + '/references/browser-qa.md'])
        );
        for (const name of [...released, 'references/browser-qa']) {
            const source = await readFile(path.join(agents[0][1], name + '.md'), 'utf8');
            expect(await readFile(path.join(env.cwd, folder, name + '.md'), 'utf8')).toBe(source);
        }
        const body = await readFile(path.join(env.cwd, guide), 'utf8');
        expect(body.split('## ADE 개발 절차')).toHaveLength(2);
        expect(body).toContain('ade qa check --development');
        expect(body).not.toContain('→ QA →');
        expect(body.endsWith('\r\n# 끝')).toBe(true);
    }
    expect(await readFile(path.join(env.cwd, '.ade/develop.md'), 'utf8')).toBe(team);
    expect(env.init()).toMatchObject({ created: [], updated: [] });
});

it('ADE-INIT-24 leaves browser QA to the CI in every installed instruction', async () => {
    await using env = await project();
    env.init();
    for (const [guide, folder] of agents) {
        const read = (name: string) => readFile(path.join(env.cwd, folder, name), 'utf8');
        const body = await read('SKILL.md');
        expect(body).toContain('브라우저 QA를 실행하지 않는 규칙은 `.ade/develop.md`보다 우선한다');
        expect(body).not.toMatch(/ade qa (?:explore|run)/u);
        expect(await readFile(path.join(env.cwd, guide), 'utf8')).toContain('CI에 맡긴다');
        // Outside of the chapters about the CI, only the alias for older scripts is named.
        const qa = await read('references/qa.md');
        const [development, ci] = qa.split('## CI에서만 실행하는');
        expect(development?.replace('`ade qa run <주소> --agent`', '')).not.toMatch(
            /ade qa (?:explore|run)/u
        );
        for (const command of ['ade qa explore', '--ai', '--only BUG-'])
            expect(ci).toContain(command);
        const bugs = body.split('## 6. 버그를')[1]?.split('## 7.')[0];
        expect(bugs).toContain('회귀 테스트');
        expect(bugs).toContain('CI 재확인 대기');
    }
});

it('ADE-INIT-26 distinguishes engine duties from project rules in both skills', async () => {
    await using env = await project();
    env.init();
    for (const [, folder] of agents) {
        const read = (file: string) => readFile(path.join(env.cwd, folder, file), 'utf8');
        const skill = await read('SKILL.md');
        const implementation = skill.split('## 3. 테스트와 구현')[1]?.split('## 4.')[0];
        const heading = '공통 엔진과 프로젝트 코드의 역할';
        const link = 'browser-qa.md#' + heading.replaceAll(' ', '-');
        expect(implementation).toContain('references/' + link);
        const guide = await read('references/browser-qa.md');
        const roles = guide.split('## ' + heading)[1]?.split('\n## ')[0];
        for (const term of [
            '이력',
            '재현',
            '보고',
            'page-error',
            'server-error',
            'allow',
            'observe',
            'actions',
            'judge',
            'ADE 본체',
        ])
            expect(roles).toContain(term);
        const review = await read('references/quality-review.md');
        expect(review).toContain(link);
    }
});

interface Example {
    default: {
        observe: unknown;
        actions: (scene: unknown) => unknown;
        judge: (transition: unknown) => unknown[];
    };
}
function hasActions(value: unknown): value is { default: Pick<Example['default'], 'actions'> } {
    if (typeof value !== 'object' || value === null || !('default' in value)) return false;
    const module = value.default;
    if (typeof module !== 'object' || module === null) return false;
    return 'actions' in module && typeof module.actions === 'function';
}

function isExample(value: unknown): value is Example {
    if (!hasActions(value)) return false;
    const module = value.default;
    return 'observe' in module && 'judge' in module && typeof module.judge === 'function';
}

async function browserExample(section: string): Promise<unknown> {
    const guide = await readFile(path.join(agents[0][1], 'references/browser-qa.md'), 'utf8');
    const code = guide.split(section)[1]?.split('```js\n')[1]?.split('```')[0];
    if (code === undefined || code === '')
        throw new Error('Missing browser QA example in ' + section);
    return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}

it('ADE-INIT-26 filters engine suggestions by explicit action ID', async () => {
    const example = await browserExample('### 중복을 피하는 예');
    if (!hasActions(example)) throw new Error('Missing actions');
    const suggested = suggestedActions([
        { role: 'button', name: '목록 보기', disabled: false },
        { role: 'button', name: '전체 삭제', disabled: false },
        { role: 'link', name: '완료', disabled: false },
        { role: 'tab', name: '완료', disabled: false },
    ]);
    expect(suggested).toHaveLength(4);
    const offered = exploreActionsSchema.parse(example.default.actions({ suggested }));
    expect(offered).toEqual([suggested[0], suggested[3]]);
});

it('ADE-INIT-24 ships an example that follows the contract of browser QA', async () => {
    const loaded = await browserExample('## 파일과 모듈');
    if (!isExample(loaded)) throw new Error('The example is not a browser QA module');
    const { observe, actions, judge, ...card } = loaded.default;
    expect(observe).toBeTypeOf('function');
    const { allow, starts } = browserQaCardSchema.parse(card);
    expect(allow.paths).toEqual(expect.arrayContaining([...starts]));
    const state = { screen: '목록 있음', items: ['빵'], count: '1' };
    const controls = [
        { role: 'textbox', name: '제목', disabled: false },
        { role: 'button', name: '추가', disabled: false },
        { role: 'button', name: '전체 삭제', disabled: false },
    ];
    const suggested = suggestedActions(controls);
    const offered = exploreActionsSchema.parse(actions({ state, controls, suggested }));
    expect(offered.map(({ id }) => id)).toEqual(['reload', 'add-empty', 'add']);
    for (const { kind } of offered.flatMap(({ steps }) => steps))
        expect(allow.steps).toContain(kind);
    const breaches = (transition: unknown) =>
        judge(transition).map((breach) => breachSchema.parse(breach));
    expect(breaches({ before: null, action: null, after: state })).toEqual([]);
    const action = offered[2];
    const lost = { screen: '목록 있음', items: ['우유'], count: '3' };
    expect(breaches({ before: state, action, after: lost }).map((item) => item.invariant)).toEqual([
        'count-matches',
        'add-keeps-others',
    ]);
});

it('ADE-INIT-25 shares only the browser QA files that the author allows', async () => {
    await using env = await project();
    const { cwd } = env;
    execFileSync('git', ['init', '-q'], { cwd });
    env.init();
    const ignore = path.join(cwd, '.ade/.gitignore');
    expect(await readFile(ignore, 'utf8')).not.toContain('browser-qa');
    await mkdir(path.join(cwd, '.ade/browser-qa/lib'), { recursive: true });
    for (const name of ['index.mjs', 'lib/todos.mjs', 'lib/draft.mjs', 'history.json'])
        await writeFile(path.join(cwd, '.ade/browser-qa', name), '');
    const visible = () =>
        execFileSync('git', ['ls-files', '--others', '--exclude-standard', '.ade/browser-qa'], {
            cwd,
            encoding: 'utf8',
        });
    expect(visible()).toBe('');
    const guide = path.join(cwd, agents[0][1], 'references/browser-qa.md');
    const text = await readFile(guide, 'utf8');
    const lines = text.split('```gitignore\n')[1]?.split('```')[0]?.replaceAll(/^ +/gmu, '');
    await appendFile(ignore, lines ?? '');
    expect(visible()).toBe('.ade/browser-qa/index.mjs\n.ade/browser-qa/lib/todos.mjs\n');
    const before = await readFile(ignore, 'utf8');
    expect(env.init()).toMatchObject({ created: [], updated: [] });
    expect(await readFile(ignore, 'utf8')).toBe(before);
});

const rules = '.ade/develop.md';

it('ADE-INIT-23 derives commands from the planned project and preserves team rules', async () => {
    await using env = await project();
    const target = path.join(env.cwd, rules);
    await writeFile(
        path.join(env.cwd, 'package.json'),
        JSON.stringify({
            packageManager: 'pnpm@10.0.0',
            scripts: { build: 'echo private-script-body', 'internal-only': 'echo private' },
        })
    );
    await writeFile(path.join(env.cwd, 'app.ts'), 'export {};');
    expect(env.init()).toHaveProperty('created', expect.arrayContaining([rules]));
    const text = await readFile(target, 'utf8');
    for (const task of ['test', 'check', 'build', 'e2e'])
        expect(text).toContain('pnpm run ' + task);
    expect(text).toContain('TypeScript');
    expect(text).not.toMatch(/private-script-body|internal-only|\{\{/u);
    const custom = '# 팀 규칙\r\n\r\n우리 프로젝트의 명령을 사용한다.\r\n';
    await writeFile(target, custom);
    const repeated = env.init();
    expect(repeated).toMatchObject({ created: [], updated: [] });
    expect(repeated).toHaveProperty('unchanged', expect.arrayContaining([rules]));
    expect(await readFile(target, 'utf8')).toBe(custom);
});

it('ADE-INIT-23 shares one workflow and provides a fallback without Node scripts', async () => {
    await using env = await project();
    env.init();
    const text = await readFile(path.join(env.cwd, rules), 'utf8');
    expect(text).toContain('CI');
    expect(text).not.toMatch(/pnpm run|npm run|\{\{/u);
    for (const [, folder] of agents) {
        for (const name of [
            'SKILL.md',
            'references/quality-review.md',
            'assets/develop-template.md',
        ]) {
            const original = await readFile(path.join(agents[0][1], name), 'utf8');
            expect(await readFile(path.join(env.cwd, folder, name), 'utf8')).toBe(original);
        }
    }
});

it.each(['.ade', rules, '.ade/.gitignore'])(
    'ADE-INIT-23 refuses linked %s before unrelated writes',
    async (file) => {
        await using env = await project();
        await using outside = await project();
        if (file !== '.ade') await mkdir(path.join(env.cwd, '.ade'));
        await symlink(outside.cwd, path.join(env.cwd, file), 'dir');
        const result = spawnSync(process.execPath, commands, { cwd: env.cwd, encoding: 'utf8' });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(file);
        await expect(readFile(path.join(env.cwd, 'AGENTS.md'))).rejects.toMatchObject({
            code: 'ENOENT',
        });
        await expect(readFile(path.join(outside.cwd, 'develop.md'))).rejects.toMatchObject({
            code: 'ENOENT',
        });
    }
);

it('ADE-INIT-23 exposes only the new rules in an existing allowlist', async () => {
    await using env = await project();
    const cwd = env.cwd;
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });
    git('init', '-q');
    await mkdir(path.join(cwd, '.ade'));
    const ignore = path.join(cwd, '.ade/.gitignore');
    await writeFile(ignore, '*\r\n!/.gitignore\r\n!/config.json\r\n');
    await writeFile(path.join(cwd, '.ade/auth.json'), 'secret');
    env.init();
    expect(git('ls-files', '--others', '--exclude-standard', '.ade').trim().split('\n')).toEqual([
        '.ade/.gitignore',
        rules,
    ]);
    expect(await readFile(ignore, 'utf8')).toBe(
        '*\r\n!/.gitignore\r\n!/config.json\r\n!/develop.md\r\n'
    );
    expect(env.init()).toMatchObject({ created: [], updated: [] });
});

it('ADE-INIT-23 leaves non-UTF-8 ignore patterns intact and reports hidden rules', async () => {
    await using env = await project();
    const cwd = env.cwd;
    execFileSync('git', ['init', '-q'], { cwd });
    await mkdir(path.join(cwd, '.ade'));
    const target = path.join(cwd, '.ade/.gitignore');
    const content = Buffer.concat([
        Buffer.from('*\n!*.json\n'),
        Buffer.of(0xff),
        Buffer.from('.json\n'),
    ]);
    await writeFile(target, content);
    const result = spawnSync(process.execPath, commands, { cwd, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(await readFile(target)).toEqual(content);
    expect(result.stderr).toContain('.ade/develop.md');
});
