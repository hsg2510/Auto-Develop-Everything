import { execFileSync, spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

function run(cwd: string, ...args: string[]): string {
    return execFileSync(process.execPath, args, { cwd, encoding: 'utf8' }).trim();
}

const runtime = {
    commander: 'apps/cli',
    playwright: 'packages/adapters/playwright',
    typescript: 'packages/adapters/source',
    zod: 'packages/contracts',
};

async function consumer() {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'ade consumer '));
    const modules = path.join(cwd, 'node_modules');
    const folder = path.join(modules, 'auto-develop-everything');
    const cleanup = () => rm(cwd, { recursive: true, force: true });
    try {
        const archive = run('.', 'scripts/pack.ts', cwd);
        await mkdir(folder, { recursive: true });
        execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', folder]);
        return { cwd, modules, folder, [Symbol.asyncDispose]: cleanup };
    } catch (error) {
        await cleanup();
        throw error;
    }
}

it('ADE-PACK-01 ships the management app, CLI and SDK declarations without workspace data', async () => {
    await using project = await consumer();
    const files = await readdir(project.folder, { recursive: true });
    expect(files).toEqual(
        expect.arrayContaining([
            'web/app/index.html',
            'cli/index.js',
            'index.d.ts',
            'README.md',
            'spec-template.md',
        ])
    );
    expect(files.join('\n')).not.toMatch(
        /(?:^|\/)(?:\.ade|tests|docs\/qa|node_modules)\b|\.(?:test|spec)\.|\.tsbuildinfo/mu
    );
    const manifest = await readFile(path.join(project.folder, 'package.json'), 'utf8');
    expect(manifest).not.toMatch(/workspace:|@ade\//u);
    const packageInfo: unknown = JSON.parse(manifest);
    expect(packageInfo).toHaveProperty('name', 'auto-develop-everything');
    expect(packageInfo).toHaveProperty(
        'bin.ade',
        expect.stringMatching(/^(?:\.\/)?cli\/index\.js$/u)
    );
    for (const dependency of Object.keys(runtime)) {
        expect(packageInfo).toHaveProperty('dependencies.' + dependency, expect.any(String));
    }
});

async function connectRuntime(modules: string) {
    // Use only third-party runtime dependencies, without registry access or workspace links.
    for (const [name, owner] of Object.entries(runtime)) {
        await symlink(
            path.resolve(owner, 'node_modules', name),
            path.join(modules, name),
            'junction'
        );
    }
}

it('ADE-PACK-02 uses the standalone CLI and SDK from the same consumer', async () => {
    await using project = await consumer();
    const { cwd, modules, folder } = project;
    await connectRuntime(modules);
    const cli = path.join(folder, 'cli/index.js');
    expect(run(cwd, cli, '--help')).toContain('explore');
    const gate: unknown = JSON.parse(run(cwd, cli, 'qa', 'check'));
    expect(gate).toMatchObject({ ready: true, counts: { specs: 0 } });
    const result: unknown = JSON.parse(
        run(
            cwd,
            '--input-type=module',
            '--eval',
            `
        import { createAgent, createQaAgent } from 'auto-develop-everything';
        const agent = createAgent();
        const qa = createQaAgent();
        try {
            console.log(JSON.stringify({ runs: agent.list(), gate: await qa.check.execute(process.cwd()) }));
        } finally {
            agent.close();
            await qa.close();
        }
    `
        )
    );
    expect(result).toEqual({ runs: [], gate });
});

it('ADE-PACK-03 keeps the workspace CLI available', () => {
    const help = run('.', 'apps/cli/dist/index.js', '--help');
    expect(help).toContain('explore');
    expect(help).toContain('serve');
});

const agents = [
    ['AGENTS.md', '.agents/skills/ade-develop'],
    ['CLAUDE.md', '.claude/skills/ade-develop'],
] as const;
const workspaceCli = path.resolve('apps/cli/dist/index.js');

async function temporaryProject() {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'ade init '));
    return { cwd, [Symbol.asyncDispose]: () => rm(cwd, { recursive: true, force: true }) };
}

it('ADE-INIT-01 ADE-INIT-13 installs skills, a spec template and test examples from the archive', async () => {
    await using project = await consumer();
    const { cwd, modules, folder } = project;
    await connectRuntime(modules);
    const cli = path.join(folder, 'cli/index.js');
    await writeFile(path.join(cwd, 'package.json'), '{"private":true}');
    const result: unknown = JSON.parse(run(cwd, cli, 'init', '--skip-install'));
    expect(await readFile(path.join(cwd, 'tests/unit/ade.test.mjs'), 'utf8')).toContain('vitest');
    expect(await readFile(path.join(cwd, 'tests/e2e/ade.spec.mjs'), 'utf8')).toContain(
        '@playwright/test'
    );
    const template = await readFile(path.join(folder, 'spec-template.md'), 'utf8');
    expect(await readFile(path.join(cwd, 'docs/specs/_template.md'), 'utf8')).toBe(template);
    for (const [guide, skill] of agents) {
        expect(result).toHaveProperty(
            'created',
            expect.arrayContaining([guide, skill + '/SKILL.md'])
        );
        expect(await readFile(path.join(cwd, guide), 'utf8')).toContain(skill + '/SKILL.md');
        const read = (name: string) => readFile(path.join(cwd, skill, name), 'utf8');
        const body = await read('SKILL.md');
        expect(body).toMatch(/^---\r?\nname: ade-develop\r?\n/u);
        expect(body).toContain('ade qa check');
        expect(await read('assets/spec-template.md')).toBe(template);
        expect(await read('assets/design-template.md')).toContain('GoF');
        for (const ref of ['example-map', 'spec-format', 'quality-review', 'qa', 'gof']) {
            const reference = await read('references/' + ref + '.md');
            expect(reference.trim()).not.toBe('');
        }
    }
    const gate: unknown = JSON.parse(run(cwd, cli, 'qa', 'check'));
    expect(gate).toMatchObject({ ready: true, counts: { specs: 0 } });
});

it('ADE-INIT-02 appends instructions once and preserves unrelated project files', async () => {
    await using project = await temporaryProject();
    const { cwd } = project;
    const other = path.join(cwd, '.agents/skills/other/SKILL.md');
    await mkdir(path.dirname(other), { recursive: true });
    await writeFile(other, 'other skill');
    await writeFile(path.join(cwd, 'package.json'), '{"private":true}');
    for (const [guide] of agents) await writeFile(path.join(cwd, guide), '# 기존 지침 ' + guide);
    const first: unknown = JSON.parse(run(cwd, workspaceCli, 'init', '--skip-install'));
    expect(first).toHaveProperty('updated', expect.arrayContaining(['AGENTS.md', 'CLAUDE.md']));
    const second: unknown = JSON.parse(run(cwd, workspaceCli, 'init', '--skip-install'));
    expect(second).toMatchObject({ created: [], updated: [] });
    for (const [guide, skill] of agents) {
        const body = await readFile(path.join(cwd, guide), 'utf8');
        expect(body.startsWith('# 기존 지침 ' + guide)).toBe(true);
        expect(body.split(skill + '/SKILL.md')).toHaveLength(2);
    }
    expect(await readFile(other, 'utf8')).toBe('other skill');
    const manifest: unknown = JSON.parse(await readFile(path.join(cwd, 'package.json'), 'utf8'));
    expect(manifest).toMatchObject({ private: true });
});

const rules = '# 팀 규칙\n';
const section = '## ADE 개발 절차';
it.each([
    { name: '팀 규칙', files: { 'AGENTS.md': rules }, first: '@AGENTS.md' },
    {
        name: '팀 규칙과 ADE 안내',
        files: { 'AGENTS.md': rules },
        guided: true,
        first: '@AGENTS.md',
    },
    { name: 'AGENTS.md 없음', files: {}, first: section },
    { name: '공백', files: { 'AGENTS.md': ' \n\n' }, first: section },
    { name: 'ADE 안내만', files: {}, guided: true, first: section },
    {
        name: '.claude/CLAUDE.md의 지침',
        files: { 'AGENTS.md': rules, '.claude/CLAUDE.md': '# Claude 규칙\n' },
        first: section,
    },
    {
        name: 'CLAUDE.md의 지침',
        files: { 'AGENTS.md': rules, 'CLAUDE.md': '# Claude 규칙\n' },
        first: '# Claude 규칙',
    },
])(
    'ADE-INIT-20 keeps AGENTS.md readable from a new CLAUDE.md: $name',
    async ({ files, guided = false, first }) => {
        await using project = await temporaryProject();
        const { cwd } = project;
        const claude = path.join(cwd, 'CLAUDE.md');
        for (const [file, text] of Object.entries(files)) {
            await mkdir(path.dirname(path.join(cwd, file)), { recursive: true });
            await writeFile(path.join(cwd, file), text);
        }
        if (guided) {
            // An interrupted installation leaves the guide in AGENTS.md without a CLAUDE.md.
            run(cwd, workspaceCli, 'init', '--skip-install');
            await rm(claude);
        }
        run(cwd, workspaceCli, 'init', '--skip-install');
        const second: unknown = JSON.parse(run(cwd, workspaceCli, 'init', '--skip-install'));
        expect(second).toMatchObject({ created: [], updated: [] });
        const body = await readFile(claude, 'utf8');
        expect(body.split('\n')[0]).toBe(first);
        expect(body.split('@AGENTS.md')).toHaveLength(first === '@AGENTS.md' ? 2 : 1);
        expect(body.split(section)).toHaveLength(2);
    }
);

it.each(['.claude/skills/ade-develop/SKILL.md', 'docs', '.agents'])(
    'ADE-INIT-03 refuses conflicting %s before writing',
    async (conflict) => {
        await using project = await temporaryProject();
        await using outside = await temporaryProject();
        const { cwd } = project;
        const target = path.join(cwd, conflict);
        if (conflict === 'docs') await symlink(outside.cwd, target, 'junction');
        else {
            await mkdir(path.dirname(target), { recursive: true });
            await writeFile(target, 'keep');
        }
        const before = await readdir(cwd, { recursive: true });
        const result = spawnSync(process.execPath, [workspaceCli, 'init'], {
            cwd,
            encoding: 'utf8',
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(conflict);
        expect(await readdir(cwd, { recursive: true })).toEqual(before);
        expect(await readdir(outside.cwd)).toEqual([]);
        if (conflict !== 'docs') expect(await readFile(target, 'utf8')).toBe('keep');
    }
);

it('ADE-INIT-04 preserves CRLF checkouts on repeated installation', async () => {
    await using project = await temporaryProject();
    const { cwd } = project;
    run(cwd, workspaceCli, 'init');
    const paths = ['AGENTS.md', '.agents/skills/ade-develop/SKILL.md', 'docs/specs/_template.md'];
    for (const file of paths) {
        const target = path.join(cwd, file);
        const content = await readFile(target, 'utf8');
        await writeFile(target, content.replaceAll(/\r?\n/gu, '\r\n'));
    }
    const result: unknown = JSON.parse(run(cwd, workspaceCli, 'init'));
    expect(result).toMatchObject({ created: [], updated: [] });
    for (const file of paths)
        expect(await readFile(path.join(cwd, file), 'utf8')).toContain('\r\n');
});

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'ADE-INIT-05 reports the failed path and can resume after permission repair',
    async () => {
        await using project = await temporaryProject();
        const { cwd } = project;
        const specs = path.join(cwd, 'docs/specs');
        await mkdir(specs, { recursive: true });
        await chmod(specs, 0o555);
        try {
            const result = spawnSync(process.execPath, [workspaceCli, 'init'], {
                cwd,
                encoding: 'utf8',
            });
            expect(result.status).toBe(1);
            expect(result.stderr).toContain('docs/specs/_template.md');
            expect(result.stderr).toContain('ade init');
        } finally {
            await chmod(specs, 0o755);
        }
        const result: unknown = JSON.parse(run(cwd, workspaceCli, 'init'));
        expect(result).toHaveProperty(
            'created',
            expect.arrayContaining(['docs/specs/_template.md'])
        );
        const guide = await readFile(path.join(cwd, 'AGENTS.md'), 'utf8');
        expect(guide.split('## ADE 개발 절차')).toHaveLength(2);
    }
);
