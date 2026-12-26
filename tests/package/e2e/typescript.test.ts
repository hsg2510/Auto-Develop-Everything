import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

const cli = path.resolve('apps/cli/dist/index.js');
const manifest = 'package.json';
const runners = ['vitest', '@playwright/test'];
const tools = [
    ...runners,
    'typescript',
    'eslint',
    'typescript-eslint',
    'eslint-config-prettier',
    'prettier',
];
const scripts = ['typecheck', 'lint', 'lint:fix', 'format', 'format:check', 'check'];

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
    for (const name of tools) await app.write('node_modules/' + name + '/package.json', '{}');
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
    expect(unit).toContain('**/e2e/**');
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
    await mkdir(path.join(app.cwd, 'node_modules/@playwright'), { recursive: true });
    for (const tool of tools)
        await symlink(
            path.resolve('node_modules', tool),
            path.join(app.cwd, 'node_modules', tool),
            'junction'
        );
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
