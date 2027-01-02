import { spawnSync } from 'node:child_process';
import {
    mkdir,
    mkdtemp,
    readFile,
    readdir,
    realpath,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const cli = path.resolve('apps/cli/dist/index.js');
const manifest = 'package.json';
const runners = ['vitest', '@playwright/test'];
const lintPlugins = [
    '@eslint/config-helpers',
    'eslint-plugin-unicorn',
    'eslint-plugin-vue',
    'vue-eslint-parser',
];
const tools = [
    ...lintPlugins,
    ...runners,
    'typescript',
    'eslint',
    'typescript-eslint',
    'eslint-config-prettier',
    'prettier',
];
const scripts = ['typecheck', 'lint', 'lint:fix', 'format', 'format:check', 'check'];

async function connectTools(cwd: string, names = tools): Promise<void> {
    for (const name of names) {
        const target = path.join(cwd, 'node_modules', name);
        await mkdir(path.dirname(target), { recursive: true });
        await symlink(path.resolve('node_modules', name), target, 'junction');
    }
}

async function project() {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ade ts '));
    const cwd = path.join(root, 'consumer');
    const bin = path.join(root, 'bin');
    await mkdir(cwd);
    await mkdir(bin);
    const write = async (file: string, text: string) => {
        const target = path.join(cwd, file);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, text);
    };
    const read = (file: string) => readFile(path.join(cwd, file), 'utf8');
    const json = async (file: string): Promise<unknown> => JSON.parse(await read(file));
    function init(...options: string[]) {
        return spawnSync(process.execPath, [cli, 'init', ...options], {
            cwd,
            encoding: 'utf8',
            env: { ...process.env, PATH: bin, npm_config_offline: 'true' },
        });
    }
    function skipInstall(): unknown {
        const result = init('--skip-install');
        expect(result.status, result.stderr).toBe(0);
        return JSON.parse(result.stdout);
    }
    return {
        bin,
        cwd,
        read,
        write,
        json,
        init,
        skipInstall,
        [Symbol.asyncDispose]: () => rm(root, { recursive: true, force: true }),
    };
}

it.each([
    ['src/main.tsx', 'export const version = 1;'],
    [manifest, '{"devDependencies":{"typescript":"5.8.3"}}'],
    ['tsconfig.json', '{\n  // custom\n  "compilerOptions": {"strict": false}\n}'],
])(
    'ADE-INIT-06 configures TypeScript from %s without invoking an installer',
    async (file, text) => {
        await using app = await project();
        await app.write(file, text);
        app.skipInstall();
        const pkg = await app.json(manifest);
        for (const tool of tools)
            expect(pkg).toHaveProperty(['devDependencies', tool], expect.any(String));
        for (const name of scripts)
            expect(pkg).toHaveProperty(['scripts', name], expect.any(String));
        if (file === manifest) expect(pkg).toHaveProperty('devDependencies.typescript', '5.8.3');
        else expect(pkg).toHaveProperty('private', true);
        if (file === 'tsconfig.json') expect(await app.read(file)).toBe(text);
        else expect(await app.json('tsconfig.json')).toHaveProperty('compilerOptions.strict', true);
        for (const config of ['eslint.config.mjs', '.prettierrc', '.prettierignore']) {
            expect(await app.read(config)).not.toBe('');
        }
    }
);

it('ADE-INIT-06 installs JS runners without TypeScript tools for dependency declarations', async () => {
    await using app = await project();
    const original = '{"name":"js-only"}';
    await app.write(manifest, original);
    await app.write('src/index.js', 'export const version = 1;');
    await app.write('node_modules/lib/index.d.ts', 'export declare const version: number;');
    app.skipInstall();
    const pkg = await app.json(manifest);
    expect(pkg).toHaveProperty('name', 'js-only');
    expect(pkg).not.toHaveProperty('devDependencies.typescript');
    for (const runner of runners)
        expect(pkg).toHaveProperty(['devDependencies', runner], expect.any(String));
    const files = await readdir(app.cwd);
    expect(files).toContain('AGENTS.md');
    for (const config of ['tsconfig.json', 'eslint.config.mjs', '.prettierrc', '.prettierignore']) {
        expect(files).not.toContain(config);
    }
});

it('ADE-INIT-07 preserves existing versions, scripts and alternate configuration names on repeat', async () => {
    await using app = await project();
    const original = {
        dependencies: { typescript: '5.9.3' },
        devDependencies: { prettier: '3.6.0' },
        scripts: { lint: 'custom-lint', check: 'custom-check', start: 'node server.js' },
    };
    await app.write(manifest, JSON.stringify(original));
    const configs = {
        'eslint.config.cjs': 'module.exports = [];',
        'prettier.config.js': 'module.exports = {semi:false};',
        '.prettierignore': 'vendor/\n',
    };
    for (const [file, text] of Object.entries(configs)) await app.write(file, text);
    app.skipInstall();
    const first = await app.read(manifest);
    expect(app.skipInstall()).toMatchObject({ created: [], updated: [] });
    expect(await app.read(manifest)).toBe(first);
    const pkg = await app.json(manifest);
    expect(pkg).toMatchObject(original);
    expect(pkg).toHaveProperty('scripts.typecheck');
    expect(pkg).not.toHaveProperty('devDependencies.typescript');
    for (const [file, text] of Object.entries(configs)) expect(await app.read(file)).toBe(text);
    const files = await readdir(app.cwd);
    expect(files).not.toContain('eslint.config.mjs');
    expect(files).not.toContain('.prettierrc');
});

it.each([
    ['packageManager', '{"packageManager":"pnpm@10.33.0"}'],
    ['pnpm-lock.yaml', '{}'],
])(
    'ADE-INIT-08 retries the failed installation using pnpm selected by %s',
    async (selector, content) => {
        await using app = await project();
        await app.write(manifest, content);
        await app.write('src/index.ts', 'export const version = 1;');
        if (selector === 'pnpm-lock.yaml') await app.write(selector, '');
        // Only this stub is on PATH, so no registry or global package manager is involved.
        await writeFile(
            path.join(app.bin, 'pnpm'),
            '#!/bin/sh\necho "$*" >> calls\n[ -f retry ]\n',
            { mode: 0o755 }
        );
        const failed = app.init('--skip-browser');
        expect(failed.status).toBe(1);
        expect(failed.stderr).toContain('ade init');
        await app.write('retry', '');
        const retried = app.init('--skip-browser');
        expect(retried.status, retried.stderr).toBe(0);
        const history = await app.read('calls');
        const calls = history.trim().split('\n');
        expect(calls).toHaveLength(2);
        for (const args of calls) {
            expect(args).toContain('install');
            expect(args).toContain('--ignore-scripts');
        }
    }
);

it('ADE-INIT-09 rejects invalid package.json before writing project files', async () => {
    await using app = await project();
    await app.write(manifest, '{bad');
    await app.write('main.ts', '');
    const before = await readdir(app.cwd);
    const result = app.init('--skip-install');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(manifest);
    expect(await app.read(manifest)).toBe('{bad');
    expect(await readdir(app.cwd)).toEqual(before);
});

it.each([false, true])('ADE-INIT-10 matches legacy ESLint configuration %s', async (legacy) => {
    await using app = await project();
    await app.write('app.ts', 'export const ok = true;');
    if (legacy) await app.write('.eslintrc.json', '{}');
    app.skipInstall();
    const pkg = await app.json(manifest);
    expect(pkg).toHaveProperty(
        'devDependencies.eslint',
        expect.stringMatching(legacy ? /^8\./u : /^10\./u)
    );
    if (legacy) {
        expect(pkg).toHaveProperty('scripts.lint', expect.stringContaining('--ext'));
        expect(await readdir(app.cwd)).not.toContain('eslint.config.mjs');
    }
});

it('ADE-INIT-11 updates the lockfile for newly declared hoisted tools only once', async () => {
    await using app = await project();
    await app.write('app.ts', '');
    for (const name of [...tools, '@types/node'])
        await app.write('node_modules/' + name + '/package.json', '{}');
    await writeFile(path.join(app.bin, 'npm'), '#!/bin/sh\necho "$*" >> calls\n', { mode: 0o755 });
    expect(app.init('--skip-browser').status).toBe(0);
    expect(app.init('--skip-browser').status).toBe(0);
    expect(await app.read('calls')).toMatch(/^install [^\n]*\n$/u);
});

it('ADE-INIT-12 skips builds for modern Yarn without a local settings file', async () => {
    await using app = await project();
    await app.write(manifest, '{"packageManager":"yarn@4.0.0"}');
    await app.write('app.ts', '');
    await writeFile(path.join(app.bin, 'yarn'), '#!/bin/sh\necho "$*" >> calls\n', { mode: 0o755 });
    expect(app.init('--skip-browser').status).toBe(0);
    expect(await app.read('calls')).toContain('--mode=skip-build');
});

it.each([
    ['src/main.ts', 'ts'],
    [manifest, 'mjs'],
    ['main.js', 'mjs'],
])('ADE-INIT-13 sets up separate unit and Chromium tests for %s', async (file, extension) => {
    await using app = await project();
    await app.write(file, file === manifest ? '{}' : 'export const value = 1;');
    app.skipInstall();
    const pkg = await app.json(manifest);
    if (file !== manifest) expect(pkg).toHaveProperty('private', true);
    for (const name of runners)
        expect(pkg).toHaveProperty(['devDependencies', name], expect.any(String));
    expect(pkg).toHaveProperty('scripts.test:unit', expect.stringContaining('vitest run'));
    expect(pkg).toHaveProperty('scripts.test:e2e', expect.stringContaining('playwright test'));
    expect(pkg).toHaveProperty('scripts.test', expect.stringMatching(/test:unit|vitest run/u));
    expect(pkg).toHaveProperty('scripts.e2e', expect.stringMatching(/test:e2e|playwright test/u));
    if (extension === 'mjs') expect(pkg).not.toHaveProperty('devDependencies.typescript');
    const unit = await app.read(extension === 'ts' ? 'vitest.config.mts' : 'vitest.config.mjs');
    expect(unit).toContain('tests/e2e/**/*');
    const browser = await app.read('playwright.config.' + extension);
    expect(browser).toContain('tests/e2e');
    expect(browser).toContain('chromium');
    expect(await app.read('tests/unit/ade.test.' + extension)).toContain('vitest');
    expect(await app.read('tests/e2e/ade.spec.' + extension)).toContain('@playwright/test');
});

it('ADE-INIT-13 keeps a folder without code or manifest free of Node tooling', async () => {
    await using app = await project();
    app.skipInstall();
    const files = await readdir(app.cwd);
    expect(files).toContain('AGENTS.md');
    expect(files).not.toContain('package.json');
    expect(files).not.toContain('tests');
});

it.each(['vite.config.ts', 'vitest.config.mts'])(
    'ADE-INIT-14 preserves %s, custom scripts, tests and tool versions',
    async (config) => {
        await using app = await project();
        const original = {
            dependencies: { vitest: '4.0.0' },
            devDependencies: { '@playwright/test': '1.60.0' },
            scripts: {
                test: 'jest',
                'test:unit': 'custom-unit',
                e2e: 'custom-e2e',
                'test:e2e': 'custom-browser',
            },
        };
        await app.write(manifest, JSON.stringify(original));
        const files = {
            [config]: 'export default {test: {environment:"node"}};',
            'playwright.config.js': 'export default {testDir:"./browser"};',
            'tests/unit/ade.test.ts': '// my unit',
            'tests/e2e/ade.spec.ts': '// my browser',
        };
        for (const [file, body] of Object.entries(files)) await app.write(file, body);
        app.skipInstall();
        expect(app.skipInstall()).toMatchObject({ created: [], updated: [] });
        const pkg = await app.json(manifest);
        expect(pkg).toMatchObject(original);
        expect(pkg).not.toHaveProperty('devDependencies.vitest');
        for (const [file, body] of Object.entries(files)) expect(await app.read(file)).toBe(body);
        const names = await readdir(app.cwd);
        expect(names).not.toContain('vitest.config.ts');
        if (config.startsWith('vite.')) expect(names).not.toContain('vitest.config.mts');
        expect(names).not.toContain('playwright.config.ts');
    }
);

it('ADE-INIT-15 retries Chromium separately after a failed browser setup and respects skip flags', async () => {
    await using app = await project();
    await app.write(manifest, '{}');
    for (const name of runners)
        await app.write(
            'node_modules/' + name + '/package.json',
            JSON.stringify({ name, exports: { './cli': './cli.js' } })
        );
    await app.write(
        'node_modules/@playwright/test/cli.js',
        String.raw`
        const fs = require('node:fs');
        fs.appendFileSync('browsers', process.argv.slice(2).join(' ')+'\n');
        if (!fs.existsSync('retry')) process.exitCode=1;
    `
    );
    await writeFile(path.join(app.bin, 'npm'), '#!/bin/sh\necho "$*" >> calls\n', { mode: 0o755 });
    app.skipInstall();
    expect(app.init('--skip-browser').status).toBe(0);
    expect(await readdir(app.cwd)).not.toContain('browsers');
    const failed = app.init();
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain('ade init');
    await app.write('retry', '');
    const result = app.init();
    expect(result.status, result.stderr).toBe(0);
    expect(await app.read('browsers')).toBe('install chromium\ninstall chromium\n');
});

it('ADE-INIT-16 refuses a linked tests directory before creating files', async () => {
    await using app = await project();
    await using outside = await project();
    await app.write(manifest, '{}');
    await symlink(outside.cwd, path.join(app.cwd, 'tests'), 'junction');
    const before = await readdir(app.cwd);
    const result = app.init('--skip-install');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('tests');
    expect(await readdir(app.cwd)).toEqual(before);
    expect(await app.read(manifest)).toBe('{}');
    expect(await readdir(outside.cwd)).toEqual([]);
});

it('ADE-INIT-17 lints generated tests outside the existing src-only project', async () => {
    await using app = await project();
    const config = '{"compilerOptions":{"strict":true,"target":"ES2022"},"include":["src"]}';
    await app.write('tsconfig.json', config);
    await app.write('src/index.ts', 'export const value = 1;');
    app.skipInstall();
    expect(await app.read('tsconfig.json')).toBe(config);
    await connectTools(app.cwd, [...tools, '@types/node']);
    const lint = spawnSync(
        process.execPath,
        [path.resolve('node_modules/eslint/bin/eslint.js'), '.'],
        { cwd: app.cwd, encoding: 'utf8' }
    );
    expect(lint.status, lint.stdout + lint.stderr).toBe(0);
}, 60_000);

it('ADE-INIT-18 restores missing examples while keeping user changes', async () => {
    await using app = await project();
    await app.write(manifest, '{}');
    app.skipInstall();
    await rm(path.join(app.cwd, 'tests/unit/ade.test.mjs'));
    await app.write('tests/e2e/ade.spec.mjs', '// edited');
    app.skipInstall();
    expect(await app.read('tests/unit/ade.test.mjs')).toContain('vitest');
    expect(await app.read('tests/e2e/ade.spec.mjs')).toBe('// edited');
});

it.each(['workspace', 'generated'])(
    'ADE-INIT-19 isolates the %s Vitest suite from other worktrees',
    async (source) => {
        await using app = await project();
        await app.write('src/main.ts', 'export const value=1;');
        if (source === 'generated') app.skipInstall();
        else {
            await app.write(manifest, '{"type":"module"}');
            await app.write('vitest.config.ts', await readFile('vitest.config.ts', 'utf8'));
            await app.write(
                'local.test.ts',
                "import {it,expect} from 'vitest'; it('local',()=>{expect(1).toBe(1)});"
            );
        }
        for (const dir of ['.claude/worktrees', '.worktrees', 'worktrees']) {
            await app.write(dir + '/copy/foreign.test.ts', "throw new Error('foreign checkout');");
        }
        await mkdir(path.join(app.cwd, 'node_modules'), { recursive: true });
        await symlink(
            path.resolve('node_modules/vitest'),
            path.join(app.cwd, 'node_modules/vitest'),
            'junction'
        );
        const run = spawnSync(
            process.execPath,
            [path.resolve('node_modules/vitest/vitest.mjs'), 'run'],
            { cwd: app.cwd, encoding: 'utf8' }
        );
        expect(run.status, run.stdout + run.stderr).toBe(0);
    },
    60_000
);

const hooks = 'eslint-plugin-react-hooks';

it.each([
    ['dependencies', 'react'],
    ['devDependencies', 'next'],
    ['peerDependencies', 'react-dom'],
])('ADE-INIT-27 detects %s.%s and preserves the result', async (field, framework) => {
    await using app = await project();
    await app.write(manifest, JSON.stringify({ [field]: { [framework]: '*' } }));
    await app.write('src/useVisible.ts', 'export const visible = true;');
    app.skipInstall();
    const pkg = await app.json(manifest);
    expect(pkg).toHaveProperty(['devDependencies', hooks], '7.1.1');
    expect(pkg).toHaveProperty('scripts.lint', 'eslint . --max-warnings=0');
    const config = await app.json('tsconfig.json');
    expect(config).toHaveProperty('compilerOptions.jsx', 'react-jsx');
    if (framework === 'next')
        expect(config).toHaveProperty('compilerOptions.plugins', [{ name: 'next' }]);
    else expect(config).not.toHaveProperty('compilerOptions.plugins');
    const lint = await app.read('eslint.config.mjs');
    expect(lint).toContain(hooks);
    expect(lint).not.toContain('ADE_REACT_');
    const second = app.init('--skip-install');
    expect(second.status, second.stderr).toBe(0);
    expect(JSON.parse(second.stdout)).toMatchObject({ created: [], updated: [] });
    expect(second.stderr).not.toContain(hooks);
});

it('ADE-INIT-27 keeps other JSX frameworks independent of React', async () => {
    await using app = await project();
    await app.write(manifest, '{"dependencies":{"preact":"*"}}');
    await app.write('view.tsx', 'export const title = "hello";');
    app.skipInstall();
    expect(await app.json(manifest)).not.toHaveProperty(['devDependencies', hooks]);
    expect(await app.json('tsconfig.json')).toHaveProperty('compilerOptions.jsx', 'preserve');
    expect(await app.read('eslint.config.mjs')).not.toMatch(/react-hooks|ADE_REACT_/u);
});

it('ADE-INIT-28 preserves custom configs and reports checks outside ADE control', async () => {
    await using app = await project();
    const original = {
        dependencies: { react: '*' },
        scripts: { check: 'custom-check', lint: 'custom-lint' },
    };
    await app.write(manifest, JSON.stringify(original));
    const lint = 'throw new Error("Do not evaluate my config");';
    const ts = '{ "compilerOptions": { "jsx": "preserve" } }';
    await app.write('eslint.config.mjs', lint);
    await app.write('tsconfig.json', ts);
    const result = app.init('--skip-install');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain('react-hooks');
    expect(result.stderr).toContain('tsconfig');
    expect(result.stderr).toContain('check');
    expect(JSON.parse(result.stdout)).toHaveProperty('created');
    expect(await app.read('eslint.config.mjs')).toBe(lint);
    expect(await app.read('tsconfig.json')).toBe(ts);
    const pkg = await app.json(manifest);
    expect(pkg).toMatchObject(original);
    expect(pkg).not.toHaveProperty(['devDependencies', hooks]);
});

it('ADE-INIT-29 catches missing side effects, unreachable code and unused labels', async () => {
    await using app = await project();
    await app.write(
        'src/app.ts',
        "import './missing.js';\nunused: { }\nthrow Error();\nconsole.log(1);"
    );
    app.skipInstall();
    const run = spawnSync(
        process.execPath,
        [path.resolve('node_modules/typescript/bin/tsc'), '--pretty', 'false'],
        { cwd: app.cwd, encoding: 'utf8' }
    );
    for (const code of ['TS2307', 'TS7027', 'TS7028'])
        expect(
            run.stdout
                .split('\n')
                .some((line) => line.startsWith('src/app.ts(') && line.includes(code)),
            run.stdout
        ).toBe(true);
}, 60_000);

it('ADE-INIT-27 ADE-INIT-29 checks real Hooks and separates production and test rules', async () => {
    await using app = await project();
    await app.write(manifest, '{"dependencies":{"react":"*"}}');
    await app.write(
        'src/use-flag.ts',
        "import {useState} from 'react';\nexport function useFlag(): boolean { return useState(true)[0]; }"
    );
    app.skipInstall();
    await connectTools(app.cwd, [...tools, hooks]);
    for (const name of ['react', '@types'])
        await symlink(
            path.resolve('apps/web/node_modules', name),
            path.join(app.cwd, 'node_modules', name),
            'junction'
        );
    // Node resolves the config's import.meta.dirname through symlinks such as /var on macOS.
    const cwd = await realpath(app.cwd);
    const lint = () => new ESLint({ cwd }).lintFiles(['.']);
    const typecheck = spawnSync(
        process.execPath,
        [path.resolve('node_modules/typescript/bin/tsc'), '--noEmit'],
        { cwd: app.cwd, encoding: 'utf8' }
    );
    expect(typecheck.status, typecheck.stdout + typecheck.stderr).toBe(0);
    const clean = await lint();
    expect(clean.flatMap((file) => file.messages)).toEqual([]);
    await app.write(
        'src/use-flag.ts',
        "import {useState} from 'react';\nexport function useFlag(active: boolean): boolean { if(active) return useState(true)[0]; return false; }"
    );
    await app.write(
        'src/screen.tsx',
        "import {useEffect} from 'react';\nexport function Screen({title}: {title: string}): null { useEffect(() => {document.title = title;}, []); return null; }"
    );
    const unsafe =
        'declare const input: unknown;\nexport const id = input as string;\nvoid Promise.resolve(1);';
    await app.write('src/types.ts', 'export interface Item { name: string }');
    await app.write(
        'src/import.ts',
        "import { Item } from './types.js';\nexport function label(item: Item): string {return item.name;}"
    );
    await app.write('src/unsafe.ts', unsafe + '\ndebugger;');
    await app.write(
        'src/unsafe.test.ts',
        unsafe + "\nimport {it} from 'vitest';\nit.only('example', () => {});"
    );
    const reports = await lint();
    const rules = (file: string) =>
        reports
            .find((report) => path.basename(report.filePath) === file)
            ?.messages.map((message) => message.ruleId);
    expect(rules('use-flag.ts')).toContain('react-hooks/rules-of-hooks');
    expect(rules('screen.tsx')).toContain('react-hooks/exhaustive-deps');
    expect(rules('import.ts')).toContain('@typescript-eslint/consistent-type-imports');
    const production = [
        '@typescript-eslint/no-floating-promises',
        '@typescript-eslint/no-unsafe-type-assertion',
    ];
    expect(rules('unsafe.ts')).toEqual(expect.arrayContaining([...production, 'no-debugger']));
    expect(rules('unsafe.test.ts')).toContain('no-restricted-properties');
    for (const rule of production) expect(rules('unsafe.test.ts')).not.toContain(rule);
}, 60_000);

it.each(['^5.2.0', 'catalog:'])(
    'ADE-INIT-28 never assumes a flat preset for %s',
    async (version) => {
        await using app = await project();
        await app.write(
            manifest,
            JSON.stringify({ dependencies: { react: '*' }, devDependencies: { [hooks]: version } })
        );
        await app.write('main.tsx', '');
        const result = app.init('--skip-install');
        expect(result.status).toBe(0);
        expect(result.stderr).toContain(hooks);
        expect(await app.json(manifest)).toHaveProperty(['devDependencies', hooks], version);
        expect(await app.read('eslint.config.mjs')).not.toContain(hooks);
    }
);

it('ADE-INIT-28 repairs the missing dependency of a generated config', async () => {
    await using app = await project();
    const manifestText = '{"dependencies":{"react":"*"}}';
    await app.write(manifest, manifestText);
    await app.write('main.tsx', '');
    app.skipInstall();
    const config = await app.read('eslint.config.mjs');
    await app.write(manifest, manifestText);
    app.skipInstall();
    expect(await app.json(manifest)).toHaveProperty(['devDependencies', hooks], '7.1.1');
    expect(await app.read('eslint.config.mjs')).toBe(config);
});

it('ADE-INIT-29 omits unsupported compiler options for an older TypeScript', async () => {
    await using app = await project();
    await app.write(manifest, '{"devDependencies":{"typescript":"5.5.4"}}');
    const result = app.init('--skip-install');
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('noUncheckedSideEffectImports');
    expect(await app.json('tsconfig.json')).not.toHaveProperty(
        'compilerOptions.noUncheckedSideEffectImports'
    );
    expect(await app.json(manifest)).toHaveProperty('devDependencies.typescript', '5.5.4');
});

it('ADE-INIT-30 applies strict project rules and respects file-specific overrides', async () => {
    await using app = await project();
    await app.write('.gitignore', 'ignored/\n');
    await app.write(
        'src/app.ts',
        `
export class Example {
    private value = 1;
    label(text: string | null): number { return text ? this.value : 0; }
}
export type Wrong = Function;
export const forced = 42 as unknown as string;
`
    );
    await app.write('src/app.js', 'const arr = []; arr.forEach(console.log);');
    await app.write(
        'src/MyButton.vue',
        '<script setup lang="ts">const name: string = "hello";</script>\n<template><button>{{ name }}</button></template>'
    );
    app.skipInstall();
    const base: unknown = JSON.parse(await readFile('tsconfig.base.json', 'utf8'));
    if (typeof base !== 'object' || base === null) throw new Error('Invalid tsconfig.base.json');
    expect(await app.json('tsconfig.json')).toMatchObject(base);
    expect(await app.json(manifest)).toHaveProperty('devDependencies.typescript-eslint', '8.77.0');
    await connectTools(app.cwd);
    const lint = new ESLint({ cwd: await realpath(app.cwd) });
    for (const file of ['ignored/file.ts', '.worktrees/branch/src/file.ts'])
        expect(await lint.isPathIgnored(file), file).toBe(true);
    const reports = await lint.lintFiles(['src']);
    expect(reports.flatMap((report) => report.messages.filter((message) => message.fatal))).toEqual(
        []
    );
    const rules = reports.flatMap((report) => report.messages.map((message) => message.ruleId));
    expect(rules).toEqual(
        expect.arrayContaining([
            '@typescript-eslint/strict-boolean-expressions',
            '@typescript-eslint/prefer-readonly',
            '@typescript-eslint/no-restricted-types',
            'no-restricted-syntax',
            '@typescript-eslint/no-inferrable-types',
            'unicorn/no-array-for-each',
        ])
    );
    const vue: unknown = await lint.calculateConfigForFile('src/MyButton.vue');
    expect(vue).toHaveProperty(['rules', 'vue/no-dupe-keys', 0], 2);
    expect(vue).toHaveProperty(['rules', 'unicorn/filename-case', 0], 0);
    const unit: unknown = await lint.calculateConfigForFile('tests/unit/ade.test.ts');
    for (const rule of [
        'max-lines-per-function',
        '@typescript-eslint/no-non-null-assertion',
        'no-restricted-syntax',
    ])
        expect(unit).toHaveProperty(['rules', rule, 0], 0);
}, 60_000);

it('ADE-INIT-31 enforces the standalone class limit on declarations and expressions', async () => {
    await using app = await project();
    await app.write('main.ts', '');
    app.skipInstall();
    await connectTools(app.cwd);
    const lint = new ESLint({ cwd: await realpath(app.cwd) });
    for (const start of ['export class Thing', 'export const Thing = class']) {
        for (const blanks of [498, 499]) {
            const source = start + ' {\n' + '\n'.repeat(blanks) + '// comment\n}';
            const reports = await lint.lintText(source, { filePath: 'src/example.test.mjs' });
            const sizes = reports.flatMap((report) =>
                report.messages.filter((message) => message.ruleId === 'ade/max-lines-per-class')
            );
            expect(sizes).toHaveLength(blanks === 498 ? 0 : 1);
        }
    }
}, 60_000);

it('ADE-INIT-32 keeps custom ESLint independent of generated plugins', async () => {
    await using app = await project();
    await app.write('main.ts', '');
    const text = 'export default [];';
    await app.write('eslint.config.mjs', text);
    const result = app.init('--skip-install');
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('ESLint');
    expect(await app.read('eslint.config.mjs')).toBe(text);
    const pkg = await app.json(manifest);
    for (const name of lintPlugins) expect(pkg).not.toHaveProperty(['devDependencies', name]);
});

it('ADE-INIT-32 repairs missing plugin declarations without changing existing versions', async () => {
    await using app = await project();
    await app.write('main.ts', '');
    app.skipInstall();
    await app.write(manifest, '{"devDependencies":{"eslint-plugin-unicorn":"^64.0.0"}}');
    app.skipInstall();
    const pkg = await app.json(manifest);
    for (const name of lintPlugins) expect(pkg).toHaveProperty(['devDependencies', name]);
    expect(pkg).toHaveProperty(['devDependencies', 'eslint-plugin-unicorn'], '^64.0.0');
    expect(app.skipInstall()).toMatchObject({ created: [], updated: [] });
});

/** One function per rule, each exactly at the product limit or `extra` above it. */
function limitSample(extra: 0 | 1): string {
    const inner = extra === 1 ? 'if (b > a) { console.log(b); }' : 'console.log(b);';
    return `
export function branches(value: number): boolean {
    return ${'value > 1 || '.repeat(9 + extra)}value > 1;
}
export function nested(values: readonly number[]): void {
    for (const a of values) { if (a > 0) { for (const b of values) { ${inner} } } }
}
export function statements(value: number): void {
${'    console.log(value);\n'.repeat(12 + extra)}}
`;
}

it('ADE-INIT-33 limits complexity, depth and statements in product code only', async () => {
    await using app = await project();
    const products = ['src/a.ts', 'src/view.tsx', 'apps/web/lib/a.mts', 'packages/core/src/a.cts'];
    const others = [
        'scripts/a.ts',
        'packages/core/tool.ts',
        'src/testing/a.ts',
        'apps/web/temp/a.ts',
        'src/a.test.ts',
        'packages/core/src/__tests__/a.ts',
        'apps/web/tests/a.ts',
    ];
    const samples = [...products, ...others];
    for (const file of samples) await app.write(file, limitSample(0));
    app.skipInstall();
    await connectTools(app.cwd);
    // Node resolves the config's import.meta.dirname through symlinks such as /var on macOS.
    const cwd = await realpath(app.cwd);
    const limits = ['complexity', 'max-depth', 'max-statements'];
    const violations = async () => {
        const reports = await new ESLint({ cwd }).lintFiles(samples);
        const messages = reports.flatMap((report) => report.messages);
        expect(messages.filter((message) => message.fatal)).toEqual([]);
        return Object.fromEntries(
            reports.map((report) => [
                path.relative(cwd, report.filePath).replaceAll(path.sep, '/'),
                report.messages
                    .map((message) => message.ruleId)
                    .filter((rule) => rule !== null && limits.includes(rule)),
            ])
        );
    };
    const none = Object.fromEntries(samples.map((file) => [file, []]));
    expect(await violations()).toEqual(none);
    for (const file of samples) await app.write(file, limitSample(1));
    expect(await violations()).toEqual({
        ...none,
        ...Object.fromEntries(products.map((file) => [file, limits])),
    });
}, 60_000);

it('ADE-INIT-33 resolves separate limits for product, general and test files', async () => {
    await using app = await project();
    await app.write('src/a.ts', 'export const value = 1;');
    for (const path of ['apps/web/lib/a.ts', 'packages/core/src/a.ts', 'apps/web/tests/helper.ts'])
        await app.write(path, 'export {};');
    app.skipInstall();
    await connectTools(app.cwd);
    const lint = new ESLint({ cwd: await realpath(app.cwd) });
    const size = { 'max-lines-per-function': [2, { max: 30 }], 'max-params': [2, 5] };
    const product = {
        ...size,
        complexity: [2, { max: 10 }],
        'max-depth': [2, 3],
        'max-statements': [2, 12],
        '@typescript-eslint/no-unsafe-type-assertion': [2],
        '@typescript-eslint/no-floating-promises': [2, { ignoreVoid: false }],
    };
    const general = { ...size, complexity: [2, { max: 15 }], 'max-depth': [2, 4] };
    const test = { complexity: [2, { max: 23 }], 'max-depth': [2, 5], 'max-params': [2, 6] };
    const cases = [
        { files: ['src/a.ts', 'apps/web/a.tsx', 'packages/core/src/a.mts'], rules: product },
        {
            files: [
                'scripts/a.ts',
                'packages/core/a.ts',
                'src/testing/a.ts',
                'src/temp/a.ts',
                'src/a.d.ts',
                'apps/web/a.d.mts',
                'packages/core/src/a.d.cts',
            ],
            rules: general,
        },
        { files: ['src/a.test.ts', 'apps/web/a.spec.tsx', 'src/__tests__/a.ts'], rules: test },
    ];
    for (const { files, rules } of cases)
        for (const file of files) {
            const config: unknown = await lint.calculateConfigForFile(file);
            expect(config, file).toMatchObject({ rules });
            if (rules !== product)
                expect(config, file).not.toHaveProperty(['rules', 'max-statements']);
            if (rules === test)
                expect(config, file).toHaveProperty(['rules', 'max-lines-per-function', 0], 0);
        }
    for (const file of ['tests/support/common.ts', 'apps/web/tests/helper.ts']) {
        const config: unknown = await lint.calculateConfigForFile(file);
        expect(config, file).toMatchObject({ rules: general });
        expect(config, file).not.toHaveProperty(['rules', 'max-statements']);
        expect(config, file).toHaveProperty(
            ['rules', '@typescript-eslint/no-non-null-assertion', 0],
            2
        );
        expect(config, file).toHaveProperty(
            ['rules', 'no-restricted-syntax'],
            expect.arrayContaining([2, expect.objectContaining({ selector: 'TSEnumDeclaration' })])
        );
        expect(config, file).toHaveProperty(
            ['rules', 'no-restricted-properties'],
            expect.arrayContaining([2, { object: 'test', property: 'only' }])
        );
    }
}, 60_000);
