import { spawnSync } from 'node:child_process';
import {
    mkdir,
    mkdtemp,
    readFile,
    readdir,
    realpath,
    rename,
    rm,
    stat,
    symlink,
    writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const cli = path.resolve('apps/cli/dist/index.js');
const manifest = 'package.json';
const settings = '.ade/quality.json';
const lintConfig = 'eslint.config.mjs';
const hooks = 'eslint-plugin-react-hooks';
const code = 'export const value = 1;\n';
const react = '{"dependencies":{"react":"*"}}';
const tools = [
    '@eslint/config-helpers',
    'eslint-plugin-unicorn',
    'eslint-plugin-vue',
    'vue-eslint-parser',
    'vitest',
    '@playwright/test',
    'typescript',
    'eslint',
    'typescript-eslint',
    'eslint-config-prettier',
    'prettier',
];

const unitTest = (title: string) =>
    `import { expect, it } from 'vitest';\nit('${title}', () => { expect(1).toBe(1); });\n`;
const browserTest = (title: string) =>
    `import { expect, test } from '@playwright/test';\ntest('${title}', () => { expect(1).toBe(1); });\n`;

async function project(name = 'consumer') {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ade quality '));
    // Node resolves the config's import.meta.dirname through symlinks such as /var on macOS.
    const cwd = path.join(await realpath(root), name);
    const bin = path.join(root, 'bin');
    await mkdir(cwd, { recursive: true });
    await mkdir(bin);
    const write = async (file: string, text: string) => {
        const target = path.join(cwd, file);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, text);
    };
    const read = (file: string) => readFile(path.join(cwd, file), 'utf8');
    const json = async (file: string): Promise<unknown> => JSON.parse(await read(file));
    // PATH is empty, so a command that tries to install packages fails instead of exiting with 0.
    const ade = (...args: string[]) =>
        spawnSync(process.execPath, [cli, ...args], {
            cwd,
            encoding: 'utf8',
            env: { ...process.env, PATH: bin, npm_config_offline: 'true' },
        });
    function expectExit(status: number, ...args: string[]): string {
        const result = ade(...args);
        const output = result.stdout + result.stderr;
        expect(result.status, args.join(' ') + '\n' + output).toBe(status);
        return output;
    }
    return {
        cwd,
        write,
        read,
        json,
        ade,
        init: () => expectExit(0, 'init', '--skip-install'),
        check: (status: 0 | 1) => expectExit(status, 'quality', 'check'),
        sync: (status: 0 | 1) => expectExit(status, 'quality', 'sync'),
        remove: (file: string) => rm(path.join(cwd, file), { recursive: true }),
        [Symbol.asyncDispose]: () => rm(root, { recursive: true, force: true }),
    };
}
type Project = Awaited<ReturnType<typeof project>>;

async function connectTools({ cwd }: Project, names = tools): Promise<void> {
    for (const name of names) {
        const target = path.join(cwd, 'node_modules', name);
        await mkdir(path.dirname(target), { recursive: true });
        await symlink(path.resolve('node_modules', name), target, 'junction');
    }
}

/** Includes modification times, so rewriting a file with the same content is a difference too. */
async function snapshot({ cwd }: Project): Promise<Record<string, string>> {
    const files: Record<string, string> = {};
    for (const entry of await readdir(cwd, { recursive: true, withFileTypes: true })) {
        const file = path.join(entry.parentPath, entry.name);
        const relative = path.relative(cwd, file);
        if (!entry.isFile() || relative.startsWith('node_modules')) continue;
        const { mtimeMs } = await stat(file);
        files[relative] = `${String(mtimeMs)}\n${await readFile(file, 'utf8')}`;
    }
    return files;
}

/** Applies a pending structure change and proves that check is read-only and sync settles. */
async function migrate(app: Project): Promise<void> {
    const before = await snapshot(app);
    app.check(1);
    expect(await snapshot(app)).toEqual(before);
    app.sync(0);
    app.check(0);
    const synced = await snapshot(app);
    app.sync(0);
    expect(await snapshot(app)).toEqual(synced);
}

async function override(app: Project, overrides: Record<string, unknown>): Promise<void> {
    const current = await app.json(settings);
    if (typeof current !== 'object' || current === null) throw new Error('Invalid ' + settings);
    await app.write(settings, JSON.stringify({ ...current, overrides }, null, 4) + '\n');
}

const configFor = ({ cwd }: Project, file: string): Promise<unknown> =>
    new ESLint({ cwd }).calculateConfigForFile(file);

async function expectProduct(app: Project, ...files: string[]): Promise<void> {
    for (const file of files)
        expect(await configFor(app, file), file).toMatchObject({
            rules: {
                complexity: [2, { max: 10 }],
                'max-depth': [2, 3],
                'max-statements': [2, 12],
            },
        });
}

function scriptOf(pkg: unknown, name: string): string {
    if (typeof pkg === 'object' && pkg !== null && 'scripts' in pkg) {
        const entries = Object.entries(pkg.scripts ?? {});
        const command: unknown = entries.find(([key]) => key === name)?.[1];
        if (typeof command === 'string') return command;
    }
    throw new Error('Missing script: ' + name);
}

function runTool({ cwd }: Project, script: string, ...args: string[]) {
    return spawnSync(process.execPath, [path.resolve('node_modules', script), ...args], {
        cwd,
        encoding: 'utf8',
    });
}

function listed(app: Project, runner: 'vitest' | 'playwright'): string {
    const result =
        runner === 'vitest'
            ? runTool(app, 'vitest/vitest.mjs', 'list', '--filesOnly')
            : runTool(app, '@playwright/test/cli.js', 'test', '--list');
    expect(result.status, result.stdout + result.stderr).toBe(0);
    return result.stdout.replaceAll('\\', '/');
}

it('ADE-INIT-34 records detected paths and starts without drift', async () => {
    await using app = await project();
    await app.write('frontend/src/main.ts', code);
    await app.write('app/page.ts', code);
    app.init();
    const quality = await app.json(settings);
    expect(quality).toMatchObject({ version: 1, detected: { react: [] }, overrides: {} });
    expect(quality).toHaveProperty(
        'detected.source',
        expect.arrayContaining(['frontend/src', 'app'])
    );
    expect(quality).toHaveProperty('managed');
    const before = await snapshot(app);
    const result = app.ade('quality', 'check');
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const report: unknown = JSON.parse(result.stdout);
    for (const key of ['detected', 'layout'])
        expect(report).toHaveProperty(
            [key, 'source'],
            expect.arrayContaining(['frontend/src', 'app'])
        );
    app.sync(0);
    expect(await snapshot(app)).toEqual(before);
});

it('ADE-INIT-34 applies product limits to the detected source paths', async () => {
    await using app = await project();
    await app.write('frontend/src/main.ts', code);
    await app.write('app/page.ts', code);
    await app.write('scripts/tool.ts', code);
    await app.write('src/unit/convert.ts', code);
    app.init();
    await connectTools(app);
    await expectProduct(app, 'frontend/src/main.ts', 'app/page.ts', 'src/unit/convert.ts');
    const general = await configFor(app, 'scripts/tool.ts');
    expect(general).toMatchObject({ rules: { complexity: [2, { max: 15 }] } });
    expect(general).not.toHaveProperty(['rules', 'max-statements']);
}, 60_000);

it('ADE-INIT-34 enables Hooks rules for React declared only in a nested package', async () => {
    await using app = await project();
    await app.write(manifest, '{"private":true}');
    await app.write('apps/web/package.json', react);
    await app.write('apps/web/src/view.tsx', code);
    app.init();
    expect(await app.json(settings)).toHaveProperty(
        'detected.react',
        expect.arrayContaining(['apps/web'])
    );
    expect(await app.json(manifest)).toHaveProperty(['devDependencies', hooks]);
    await connectTools(app, [...tools, hooks]);
    const config = await configFor(app, 'apps/web/src/view.tsx');
    expect(config).toHaveProperty(['rules', 'react-hooks/rules-of-hooks', 0], 2);
    await expectProduct(app, 'apps/web/src/view.tsx');
}, 60_000);

it('ADE-INIT-34 ADE-INIT-35 ignores build output and other checkouts', async () => {
    await using app = await project();
    const ignored = ['dist', 'coverage', '.worktrees/copy', 'worktrees/copy', 'node_modules/ui'];
    await app.write('src/main.ts', code);
    for (const dir of ignored) {
        await app.write(dir + '/package.json', react);
        await app.write(dir + '/src/view.tsx', code);
        await app.write(dir + '/src/foreign.test.ts', "throw new Error('foreign checkout');");
        await app.write(dir + '/e2e/foreign.spec.ts', "throw new Error('foreign checkout');");
    }
    app.init();
    const quality = await app.json(settings);
    expect(quality).toHaveProperty('detected.react', []);
    for (const field of ['source', 'unitTests', 'e2eTests'])
        for (const dir of ignored)
            expect(quality).toHaveProperty(
                ['detected', field],
                expect.not.arrayContaining([expect.stringMatching(new RegExp('^' + dir, 'u'))])
            );
    expect(await app.json(manifest)).not.toHaveProperty(['devDependencies', hooks]);
    await connectTools(app);
    const lint = new ESLint({ cwd: app.cwd });
    for (const dir of ignored)
        expect(await lint.isPathIgnored(dir + '/src/view.tsx'), dir).toBe(true);
    expect(await lint.isPathIgnored('src/main.ts')).toBe(false);
    expect(listed(app, 'vitest')).not.toContain('foreign');
    expect(listed(app, 'playwright')).not.toContain('foreign');
}, 60_000);

it('ADE-INIT-35 runs unit and browser tests from every location exactly once', async () => {
    await using app = await project();
    await app.write('src/main.ts', code);
    await app.write('src/main.test.ts', unitTest('unit-root'));
    await app.write('apps/web/src/view.test.ts', unitTest('unit-web'));
    await app.write('apps/web/e2e/login.spec.ts', browserTest('browser-web'));
    await app.write('e2e/home.spec.ts', browserTest('browser-root'));
    app.init();
    expect(await app.json(settings)).toHaveProperty(
        'detected.e2eTests',
        expect.arrayContaining(['apps/web/e2e', 'e2e'])
    );
    await connectTools(app);
    const unit = listed(app, 'vitest');
    for (const file of ['src/main.test.ts', 'apps/web/src/view.test.ts'])
        expect(unit).toContain(file);
    expect(unit).not.toMatch(/login\.spec|home\.spec/u);
    // Overlapping test directories would list the same test twice.
    const browser = listed(app, 'playwright');
    for (const title of ['browser-web', 'browser-root'])
        expect(browser.split(title), browser).toHaveLength(2);
    expect(browser).not.toMatch(/unit-root|unit-web/u);
}, 60_000);

it('ADE-INIT-35 type-checks tests outside the existing tsconfig', async () => {
    await using app = await project();
    const tsconfig =
        '{"compilerOptions":{"strict":true,"target":"ES2022","module":"NodeNext","skipLibCheck":true,"noEmit":true},"include":["src"]}';
    await app.write('tsconfig.json', tsconfig);
    const custom = '{"include":["tests/**/*"]}';
    await app.write('tsconfig.ade-tests.json', custom);
    await app.write('src/main.ts', code);
    const tests = ['apps/web/e2e/login.spec.ts', 'e2e/home.spec.ts'];
    for (const file of tests) await app.write(file, browserTest('typed'));
    app.init();
    expect(await app.read('tsconfig.json')).toBe(tsconfig);
    expect(await app.read('tsconfig.ade-tests.json')).toBe(custom);
    await connectTools(app, [...tools, '@types/node']);
    const command = scriptOf(await app.json(manifest), 'typecheck');
    const typecheck = () =>
        spawnSync(command, {
            cwd: app.cwd,
            encoding: 'utf8',
            shell: true,
            env: {
                ...process.env,
                PATH:
                    path.resolve('node_modules/.bin') +
                    path.delimiter +
                    (process.env['PATH'] ?? ''),
            },
        });
    const clean = typecheck();
    expect(clean.status, clean.stdout + clean.stderr).toBe(0);
    for (const file of tests) await app.write(file, "export const wrong: number = 'text';\n");
    const broken = typecheck();
    expect(broken.status).not.toBe(0);
    for (const file of tests) expect(broken.stdout).toContain(file);
}, 60_000);

it('ADE-INIT-36 follows added, moved and deleted source paths', async () => {
    await using app = await project();
    await app.write('frontend/src/main.ts', code);
    app.init();
    await connectTools(app);

    await app.write('app/page.ts', code);
    await migrate(app);
    await expectProduct(app, 'frontend/src/main.ts', 'app/page.ts');

    await rename(path.join(app.cwd, 'frontend'), path.join(app.cwd, 'client'));
    await migrate(app);
    await expectProduct(app, 'client/src/main.ts', 'app/page.ts');

    await app.remove('app');
    await migrate(app);
    const quality = await app.json(settings);
    expect(quality).toHaveProperty('detected.source', expect.arrayContaining(['client/src']));
    for (const gone of ['app', 'frontend/src'])
        expect(quality).toHaveProperty('detected.source', expect.not.arrayContaining([gone]));
}, 60_000);

it('ADE-INIT-36 follows a nested React package without losing manifest values', async () => {
    await using app = await project();
    const original = { name: 'shop', scripts: { start: 'node server.js' }, custom: { keep: true } };
    await app.write(manifest, JSON.stringify(original));
    await app.write('src/main.ts', code);
    app.init();
    expect(await app.read(lintConfig)).not.toContain(hooks);

    await app.write('apps/web/package.json', react);
    await app.write('apps/web/src/view.tsx', code);
    await migrate(app);
    expect(await app.read(lintConfig)).toContain(hooks);
    const pkg = await app.json(manifest);
    expect(pkg).toMatchObject(original);
    // Without the declaration a fresh clone could not load the synced config.
    expect(pkg).toHaveProperty(['devDependencies', hooks]);

    await app.remove('apps');
    await migrate(app);
    expect(await app.read(lintConfig)).not.toContain(hooks);
    expect(await app.json(settings)).toHaveProperty('detected.react', []);
    expect(await app.json(manifest)).toMatchObject(original);
});

it('ADE-INIT-36 moves the browser test scope of both runners', async () => {
    await using app = await project();
    await app.write('src/main.ts', code);
    await app.write('e2e/home.spec.ts', browserTest('browser-root'));
    app.init();
    await connectTools(app);

    await app.write('apps/web/e2e/login.spec.ts', browserTest('browser-web'));
    await migrate(app);
    for (const title of ['browser-root', 'browser-web'])
        expect(listed(app, 'playwright')).toContain(title);

    await app.remove('e2e');
    await migrate(app);
    const browser = listed(app, 'playwright');
    expect(browser).toContain('browser-web');
    expect(browser).not.toContain('browser-root');
    expect(listed(app, 'vitest')).not.toContain('login.spec');
}, 60_000);

it('ADE-INIT-36 keeps explicitly selected paths while detection changes', async () => {
    await using app = await project();
    await app.write('src/main.ts', code);
    await app.write('lib/engine.ts', code);
    app.init();
    await connectTools(app);
    const overrides = { source: ['lib'] };
    await override(app, overrides);
    await migrate(app);
    await expectProduct(app, 'lib/engine.ts');

    await app.write('app/page.ts', code);
    app.sync(0);
    app.check(0);
    await expectProduct(app, 'lib/engine.ts');
    expect(await app.json(settings)).toHaveProperty('overrides', overrides);
}, 60_000);

it('ADE-INIT-36 never rewrites or runs configuration written by the user', async () => {
    await using app = await project();
    const text = 'throw new Error("Do not evaluate my config");\n';
    const configs = {
        [lintConfig]: text,
        'vitest.config.mts': text,
        'playwright.config.ts': text,
        'tsconfig.json': '{\n  // custom\n  "compilerOptions": {"strict": true}\n}',
        '.prettierrc': '{"semi":false}',
    };
    const scripts = { lint: 'custom-lint', typecheck: 'custom-types', check: 'custom-check' };
    await app.write(manifest, JSON.stringify({ scripts }));
    await app.write('src/main.ts', code);
    for (const [file, content] of Object.entries(configs)) await app.write(file, content);
    app.init();
    app.check(0);

    await app.write('app/page.ts', code);
    await app.write('apps/web/package.json', react);
    await app.write('apps/web/e2e/login.spec.ts', browserTest('browser-web'));
    app.sync(0);
    app.check(0);
    for (const [file, content] of Object.entries(configs))
        expect(await app.read(file), file).toBe(content);
    expect(await app.json(manifest)).toMatchObject({ scripts });
});

it.each([lintConfig, 'vitest.config.mts', 'playwright.config.ts'])(
    'ADE-INIT-36 refuses to overwrite the edited %s and writes nothing',
    async (file) => {
        await using app = await project();
        await app.write('src/main.ts', code);
        app.init();
        await app.write(file, (await app.read(file)) + '\n// edited by the team\n');
        // A pending migration must not hide or overwrite the edit.
        await app.write('app/page.ts', code);
        await app.write('apps/web/e2e/login.spec.ts', browserTest('browser-web'));
        const before = await snapshot(app);
        app.check(1);
        expect(app.sync(1)).toContain(file);
        expect(await snapshot(app)).toEqual(before);
    }
);

it.each(['../outside', '/outside'])(
    'ADE-INIT-36 rejects the selected path %s outside the project',
    async (dir) => {
        await using app = await project();
        await app.write('src/main.ts', code);
        app.init();
        await override(app, { source: [dir] });
        const before = await snapshot(app);
        app.check(1);
        app.sync(1);
        expect(await snapshot(app)).toEqual(before);
    }
);

it('ADE-INIT-36 reports a broken settings file without replacing it', async () => {
    await using app = await project();
    await app.write('src/main.ts', code);
    app.init();
    await app.write(settings, '{bad');
    const before = await snapshot(app);
    expect(app.check(1)).toContain('quality.json');
    expect(app.sync(1)).toContain('quality.json');
    expect(await snapshot(app)).toEqual(before);
});

it('ADE-INIT-37 installs the check and sync steps for both coding agents', async () => {
    await using app = await project();
    await app.write('src/main.ts', code);
    app.init();
    for (const dir of ['.agents', '.claude']) {
        const skill = await app.read(dir + '/skills/ade-develop/SKILL.md');
        expect(skill).toContain('ade quality check');
        expect(skill).toContain('ade quality sync');
    }
});

it('ADE-INIT-35 ADE-INIT-36 scopes both suites to the worktree root and respects overrides', async () => {
    await using app = await project('.codex/worktrees/a [test]');
    await app.write('src/app.ts', code);
    await app.write('e2e/local.test.ts', unitTest('local'));
    await app.write('browser/signup.spec.ts', browserTest('signup'));
    await app.write('nested/browser/parser.test.ts', unitTest('parser'));
    app.init();
    await override(app, { e2eTests: ['tests/e2e', 'browser'] });
    await migrate(app);
    await connectTools(app);
    expect(scriptOf(await app.json(manifest), 'test:unit')).toBe('vitest run');
    const browser = listed(app, 'playwright');
    expect(browser).toContain('signup');
    expect(browser).not.toMatch(/parser|local\.test/u);
    const unit = listed(app, 'vitest');
    expect(unit).toContain('parser.test');
    expect(unit).toContain('local.test');
    expect(unit).not.toContain('signup');
}, 60_000);

it('ADE-INIT-36 leaves a migration to Vite intact', async () => {
    await using app = await project();
    await app.write('src/app.ts', code);
    app.init();
    await app.remove('vitest.config.mts');
    await app.write('vite.config.ts', 'export default {};');
    expect(app.sync(0)).toContain('vite.config.ts');
    expect(await readdir(app.cwd)).not.toContain('vitest.config.mts');
    app.check(0);
});

it('ADE-INIT-36 rejects links in selected directories before any writes', async () => {
    await using app = await project();
    await using outside = await project();
    await app.write('src/app.ts', code);
    app.init();
    await symlink(outside.cwd, path.join(app.cwd, 'linked'), 'junction');
    await override(app, { unitTests: ['linked/tests'] });
    const before = await snapshot(app);
    app.check(1);
    app.sync(1);
    expect(await snapshot(app)).toEqual(before);
});

it('ADE-INIT-34 handles dynamic Next.js routes as source, not glob syntax', async () => {
    await using app = await project();
    await app.write(manifest, '{"dependencies":{"next":"16"}}');
    await app.write('app/[slug]/page.tsx', code);
    await app.write('app/(admin)/layout.tsx', code);
    app.init();
    app.check(0);
    await connectTools(app, [...tools, hooks]);
    await expectProduct(app, 'app/[slug]/page.tsx', 'app/(admin)/layout.tsx');
    expect(await app.json(settings)).toHaveProperty('detected.source', ['app']);
});

it('ADE-INIT-34 shares the quality profile and keeps private ADE files out of Git', async () => {
    await using app = await project();
    const git = (...args: string[]) => spawnSync('git', args, { cwd: app.cwd, encoding: 'utf8' });
    expect(git('init', '-q').status).toBe(0);
    await app.write('src/main.ts', code);
    app.init();
    await app.write('.ade/private.json', '{}');
    await app.write('.ade/runs/result.json', '{}');
    expect(
        git('check-ignore', '--', settings, '.ade/private.json', '.ade/runs/result.json')
            .stdout.trim()
            .split(/\r?\n/u)
    ).toEqual(['.ade/private.json', '.ade/runs/result.json']);
});

it('ADE-INIT-36 includes Vue formatting and respects a team type checker', async () => {
    await using app = await project();
    await app.write('client/App.vue', '<template><main /></template>');
    app.init();
    expect(scriptOf(await app.json(manifest), 'format:check')).toContain('vue');
    expect(app.check(0)).toContain('vue-tsc');
    const doc = await app.json(manifest);
    if (typeof doc !== 'object' || doc === null) throw new Error('Expected a manifest');
    await app.write(manifest, JSON.stringify({ ...doc, dependencies: { 'vue-tsc': '*' } }));
    await migrate(app);
    expect(scriptOf(await app.json(manifest), 'typecheck')).toBe('vue-tsc --noEmit');
});
