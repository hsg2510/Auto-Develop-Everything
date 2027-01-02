import { execFileSync, spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import {
    hostForChecks,
    withBrokenBubblewrap,
} from '../../../packages/adapters/qa-sandbox/testing/host.js';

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
            'cli/workflow/references/browser-qa.md',
            'index.d.ts',
            'README.md',
            'spec-template.md',
        ])
    );
    expect(files.join('\n')).not.toMatch(
        /(?:^|\/)(?:\.ade|tests|docs\/qa|node_modules)\b|\.(?:test|spec)\.|\.tsbuildinfo/mu
    );
    const guide = await readFile(path.join(project.folder, 'README.md'), 'utf8');
    for (const term of ['Linux', '/usr/bin/bwrap', '--with-deps', 'DISPLAY'])
        expect(guide).toContain(term);
    expect(guide).not.toContain('macOS에서만');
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
    expect(run(cwd, cli, 'project', 'e2e', '--help')).toContain('project e2e');
    expect(run(cwd, cli, 'qa', 'explore', '--help')).toContain('--no-history');
    expect(run(cwd, cli, 'qa', 'sync', '--help')).toContain('--e2e');
    const development: unknown = JSON.parse(run(cwd, cli, 'qa', 'check', '--development'));
    expect(development).toMatchObject({ scope: 'development', ready: true, deferred: [] });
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

it('AI-ASK-08 asks for structured answers through the root of the archive', async () => {
    await using project = await consumer();
    const { cwd, modules } = project;
    await connectRuntime(modules);
    // No case reaches a model: each is refused or cancelled before a CLI or a login is looked for.
    const script = `
        import { askStructured } from 'auto-develop-everything';
        const text = { type: 'string' };
        const schema = { type: 'object', properties: { text }, required: ['text'], additionalProperties: false };
        const signal = AbortSignal.abort();
        const cases = [
            { schema, signal },
            { schema, signal, provider: 'codex' },
            { schema, signal, provider: 'gemini' },
            { schema: { type: 'object' }, signal },
        ];
        const codes = cases.map((options) =>
            askStructured({ input: 'secret', ...options }).then(() => 'answer', (error) => error.message)
        );
        console.log(JSON.stringify(await Promise.all(codes)));
    `;
    expect(JSON.parse(run(cwd, '--input-type=module', '--eval', script))).toEqual([
        'CLAUDE_CANCELLED',
        'CODEX_CANCELLED',
        'INVALID_STRUCTURED_REQUEST',
        'UNSUPPORTED_ANSWER_SCHEMA',
    ]);
});

it('AI-ASK-08 declares the request and the answer for TypeScript', async () => {
    await using project = await consumer();
    const { cwd, modules } = project;
    await connectRuntime(modules);
    const program = `
        import { askStructured, type StructuredRequest } from 'auto-develop-everything';
        const request: StructuredRequest = { input: 'x', schema: {}, provider: 'codex', effort: 'low', timeoutMs: 1 };
        const answer: Promise<Record<string, unknown>> = askStructured(request);
        // @ts-expect-error The values of an answer are unknown.
        const wrong: Promise<Record<string, string>> = askStructured(request);
        // @ts-expect-error There is no such provider.
        const other: StructuredRequest = { ...request, provider: 'gemini' };
        export { answer, wrong, other };
    `;
    await writeFile(path.join(cwd, 'use.mts'), program);
    const options = ['--noEmit', '--strict', '--skipLibCheck', '--module', 'nodenext'];
    const compiler = path.join(modules, 'typescript/bin/tsc');
    // A failure throws together with what the compiler has printed.
    expect(run(cwd, compiler, ...options, '--lib', 'esnext,dom', 'use.mts')).toBe('');
});

it('ADE-PACK-04 QA-AGENT-25 prepares a QA agent of a project from the archive alone', async () => {
    await using project = await consumer();
    const { cwd, modules, folder } = project;
    await connectRuntime(modules);
    const cli = path.join(folder, 'cli/index.js');
    const app = path.join(cwd, 'app');
    await mkdir(path.join(app, 'docs/specs'), { recursive: true });
    const template = await readFile(path.join(folder, 'spec-template.md'), 'utf8');
    await writeFile(path.join(app, 'docs/specs/todo.md'), template.replace('draft', 'ready'));
    await mkdir(path.join(app, 'src/todos'), { recursive: true });
    await writeFile(path.join(app, 'src/todos/add.ts'), 'export {};\n');
    const home = path.join(cwd, 'agents');
    const place = ['--project', app, '--agent-home', home, '--agent-name', 'app'];
    const setup: unknown = JSON.parse(run(cwd, cli, 'qa', 'setup', ...place));
    expect(setup).toHaveProperty('coverage.uncovered');
    const guide = 'references/qa-agent.md';
    expect(await readFile(path.join(home, 'app/brief/GUIDE.md'), 'utf8')).toBe(
        await readFile(path.join('.agents/skills/ade-develop', guide), 'utf8')
    );
    const files = await readdir(app);
    expect(files.toSorted()).toEqual(['docs', 'src']);
    // The check is broken on purpose: only a sandbox that works can tell why.
    const check = path.join(home, 'app/draft/checks/broken.mjs');
    await writeFile(check, "import 'node:fs';\nexport default {};\n");
    const validate = [cli, 'qa', 'validate', ...place];
    const checked = spawnSync(process.execPath, validate, { cwd, encoding: 'utf8' });
    expect(checked.status).toBe(1);
    expect(checked.stderr).toContain(
        hostForChecks() === 'works' ? 'import refused: node:fs' : '격리할 수 없어'
    );
    const { program, args, env } = withBrokenBubblewrap(cwd, validate);
    const options = {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, ADE_HOME: path.join(cwd, 'home'), ...env },
    } as const;
    const refused = spawnSync(program, args, options);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('격리할 수 없어');
    expect(refused.stderr).not.toContain('import refused');
});

it('ADE-PACK-05 brings the launcher and the pinned dependencies of its version', async () => {
    await using project = await consumer();
    const { cwd, modules, folder } = project;
    await connectRuntime(modules);
    const cli = path.join(folder, 'cli/index.js');
    const app = path.join(cwd, 'app');
    await mkdir(app);
    execFileSync('git', ['init', '-q'], { cwd: app });
    const names = await readdir(cwd);
    const archive = path.join(cwd, names.find((name) => name.endsWith('.tgz')) ?? '');
    const env = { ...process.env, ADE_HOME: path.join(cwd, 'home') };
    const args = [cli, 'project', 'init', '--no-install', '--archive', archive];
    execFileSync(process.execPath, args, { cwd: app, env, stdio: 'ignore' });
    const read = async (file: string) =>
        JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    const about = await read(path.join(folder, 'package.json'));
    const lock = await read(path.join(app, '.ade/ade.lock.json'));
    const packages = lock['packages'] as Record<string, Record<string, unknown>>;
    expect(packages['']).toMatchObject({
        version: about['version'],
        dependencies: about['dependencies'],
    });
    for (const [name, version] of Object.entries(about['dependencies'] as Record<string, string>))
        expect(packages['node_modules/' + name]).toMatchObject({
            version,
            integrity: expect.stringMatching(/^sha512-/u) as string,
        });
    const config = await read(path.join(app, '.ade/config.json'));
    expect(config).toMatchObject({ ade: { version: about['version'] } });
    expect(run(cwd, cli, '--version')).toBe(about['version']);
    const launcher = await readFile(path.join(app, '.ade/ade.mjs'), 'utf8');
    expect(launcher).toContain(await readFile(path.join(folder, 'runtime/launcher.js'), 'utf8'));
});

it('ADE-PACK-01 leaves nothing behind that an earlier build has written', async () => {
    await using project = await temporaryProject();
    const { cwd } = project;
    for (const name of ['.agents', '.prettierrc', 'apps/cli/workflow']) {
        await mkdir(path.dirname(path.join(cwd, name)), { recursive: true });
        await symlink(path.resolve(name), path.join(cwd, name));
    }
    const runtime = 'packages/adapters/runtime';
    await mkdir(path.join(cwd, runtime, 'dist'), { recursive: true });
    await symlink(path.resolve(runtime, 'ade.lock.json'), path.join(cwd, runtime, 'ade.lock.json'));
    const workflow = path.join(cwd, 'apps/cli/dist/workflow');
    await mkdir(path.join(workflow, 'references'), { recursive: true });
    for (const name of ['obsolete.md', 'references/obsolete.md'])
        await writeFile(path.join(workflow, name), 'old');
    run(cwd, path.resolve('scripts/workflow.ts'));
    const files = await readdir(workflow, { recursive: true });
    expect(files).toContain('SKILL.md');
    expect(files.join(' ')).not.toContain('obsolete');
});

it('ADE-PACK-06 can only go to the registry of the company', async () => {
    await using project = await consumer();
    const packed = await readFile(path.join(project.folder, 'package.json'), 'utf8');
    const about: unknown = JSON.parse(packed);
    expect(about).toHaveProperty('publishConfig', {
        registry: 'https://artifactory.navercorp.com/artifactory/api/npm/npm-local/',
    });
    expect(about).not.toHaveProperty('private');
    const root: unknown = JSON.parse(await readFile('package.json', 'utf8'));
    expect(root).toHaveProperty('private', true);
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
    expect(await readFile(path.join(cwd, '.ade/develop.md'), 'utf8')).toContain('npm run test');
    for (const name of ['SKILL.md', 'references/quality-review.md', 'assets/develop-template.md']) {
        const source = await readFile(path.join(agents[0][1], name), 'utf8');
        expect(await readFile(path.join(folder, 'cli/workflow', name), 'utf8')).toBe(source);
    }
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

it.each(['pin-first', 'rules-first', 'existing-data', 'private-rules'])(
    'ADE-INIT-23 ADE-PROJECT-03 keeps rules visible with %s',
    async (order) => {
        await using bundle = await consumer();
        await connectRuntime(bundle.modules);
        const cli = path.join(bundle.folder, 'cli/index.js');
        const archiveFiles = await readdir(bundle.cwd);
        const name = archiveFiles.find((file) => file.endsWith('.tgz')) ?? '';
        await using env = await temporaryProject();
        const { cwd } = env;
        const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });
        git('init', '-q');
        const home = path.join(bundle.cwd, 'home');
        const execute = (...args: string[]) =>
            execFileSync(process.execPath, [cli, ...args], {
                cwd,
                stdio: 'pipe',
                env: { ...process.env, ADE_HOME: home },
            });
        const pin = () =>
            execute('project', 'init', '--no-install', '--archive', path.join(bundle.cwd, name));
        if (order === 'pin-first') pin();
        if (order === 'private-rules') {
            await mkdir(path.join(cwd, '.ade'));
            await writeFile(path.join(cwd, '.gitignore'), '/.ade/develop.md\n');
            await writeFile(path.join(cwd, '.ade/develop.md'), 'custom');
        }
        if (order === 'existing-data') {
            await mkdir(path.join(cwd, '.ade'));
            await writeFile(path.join(cwd, '.ade/ade.sqlite'), 'history');
        }
        execute('init', '--skip-install');
        const target = path.join(cwd, '.ade/develop.md');
        await writeFile(target, 'custom');
        if (order !== 'pin-first') pin();
        execute('init', '--skip-install');
        expect(await readFile(target, 'utf8')).toBe('custom');
        const files = git('ls-files', '--others', '--exclude-standard', '.ade').split('\n');
        expect(files).toEqual(expect.arrayContaining(['.ade/config.json', '.ade/qa/agent.json']));
        expect(files.includes('.ade/develop.md')).toBe(order !== 'private-rules');
        expect(files).not.toContain('.ade/ade.sqlite');
    }
);
