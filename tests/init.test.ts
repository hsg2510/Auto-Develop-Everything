import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
        const qa = body.split('## 5. QA')[1]?.split('## 6.')[0];
        expect(qa).toContain('references/qa.md#전용-검사의-실행-순서');
        expect(qa).toMatch(/ade qa sync.*ade qa sync.*ade qa check/su);
        expect(await read('assets/design-template.md')).toContain('GoF');
        expect(await read('references/gof.md')).toContain('Strategy');
        const instructions = await read('references/qa.md');
        expect(instructions).toContain('(qa-agent.md)');
        expect(instructions).toContain('### 전용 검사의 실행 순서');
        const steps = instructions.split('### 전용 검사의 실행 순서')[1]?.split('## 일반 QA')[0];
        expect(steps).toContain('ade qa validate <주소>');
        expect(steps).toContain('ade project qa <주소>');
        expect(steps).toMatch(
            /`ade qa sync`.*`ade qa sync <주소>`.*`ade qa run <주소> --agent`.*`ade qa sync`.*`ade qa check`/su
        );
        expect(await read('references/qa-agent.md')).toContain('ade qa validate');
    }
    expect(env.init()).toMatchObject({ created: [], updated: [] });
});

it('ADE-INIT-21 keeps feature QA planning and authoring in the repository and installed skills', async () => {
    await using env = await project();
    env.init();
    const installed = agents.map(([, folder]) => path.join(env.cwd, folder));
    for (const folder of ['.agents/skills/ade-develop', ...installed]) {
        const read = (name: string) => readFile(path.join(folder, name), 'utf8');
        const body = await read('SKILL.md');
        const [design, implementation] = body.split('## 3. 테스트와 구현');
        expect(design).toContain('references/qa.md#기능별-qa-설계');
        const coding = implementation?.split('## 4.')[0];
        expect(coding).toContain('개발 에이전트');
        expect(coding).toContain('references/qa.md#전용-검사-작성과-갱신');
        expect(implementation).toContain('current: true');
        expect(await read('assets/design-template.md')).toContain('전용 검사');
        const guide = await read('references/qa.md');
        expect(guide).toContain('### 기능별 QA 설계');
        const authoring = guide.split('### 전용 검사 작성과 갱신')[1]?.split('## 준비')[0];
        for (const field of ['current: true', 'tested', 'covers', 'faults']) {
            expect(authoring).toContain(field);
        }
        expect(guide).toContain('ade project save');
    }
});

function previousGuide(folder: string) {
    return [
        '# 팀 규칙',
        '## ADE 개발 절차',
        '',
        '기능을 추가하거나 동작을 바꾸거나 버그를 고칠 때 [ade-develop](' +
            folder +
            '/SKILL.md)을 따른다.',
        'docs/specs/의 명세를 먼저 확인하고 인수 조건 ID가 있는 테스트, 구현, 품질 검사, QA와 회귀 테스트 순으로 진행한다.',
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
