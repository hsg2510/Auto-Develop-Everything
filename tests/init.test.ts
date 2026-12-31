import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
        expect(await read('assets/design-template.md')).toContain('GoF');
        expect(await read('references/gof.md')).toContain('Strategy');
        expect(await read('references/qa.md')).toContain('(qa-agent.md)');
        expect(await read('references/qa-agent.md')).toContain('ade qa validate');
    }
    expect(env.init()).toMatchObject({ created: [], updated: [] });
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
