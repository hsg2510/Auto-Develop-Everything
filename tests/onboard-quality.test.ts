import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { inspectQuality } from '../apps/cli/onboard-quality.js';

async function project(files: Readonly<Record<string, string>>) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ade-onboard-'));
    async function write(file: string, text: string): Promise<void> {
        await mkdir(path.dirname(path.join(root, file)), { recursive: true });
        await writeFile(path.join(root, file), text);
    }
    for (const [file, text] of Object.entries(files)) await write(file, text);
    return {
        root,
        write,
        [Symbol.asyncDispose]: () => rm(root, { recursive: true, force: true }),
    };
}

const web = JSON.stringify({
    scripts: { lint: 'eslint .' },
    dependencies: { next: '16.0.0', react: '19.0.0' },
    devDependencies: { vitest: '4.0.0' },
});
const monorepo = {
    'package.json': '{"private":true}',
    'pnpm-lock.yaml': 'lockfileVersion: 9',
    'tsconfig.base.json': '{}',
    'eslint.strict.config.mjs': "import rule from './tools/no-foo.mjs';\nexport default [rule];",
    'tools/no-foo.mjs': "import { name } from './name.js';\nexport default name;",
    'tools/name.ts': "export const name = 'foo';",
    'tools/unrelated.ts': 'export {};',
    'scripts/eslint/max-lines.mjs': 'export default {};',
    '.prettierrc': '{}',
    'apps/web/package.json': web,
    'apps/web/tsconfig.json': '{}',
    'apps/web/vitest.config.ts': 'export default {};',
    'apps/web/src/page.tsx': 'export {};',
    'apps/web/src/page.test.tsx': 'export {};',
    'apps/web/tests/e2e/home.spec.ts': 'export {};',
    'apps/api/pyproject.toml': '[project]\ndependencies = ["fastapi>=0.110"] # not django\n',
    'apps/api/requirements-dev.txt': 'pytest==8.0.0\n',
    'apps/api/ruff.toml': 'line-length = 100',
    'apps/api/server/main.py': 'app = None',
    'apps/api/tests/test_main.py': 'def test_main(): pass',
};

it('ADE-ONBOARD-02 finds nested quality settings, custom lint rules and code paths', async () => {
    await using env = await project(monorepo);
    const result = inspectQuality(env.root);
    expect(result.files).toEqual([
        '.prettierrc',
        'apps/api/pyproject.toml',
        'apps/api/requirements-dev.txt',
        'apps/api/ruff.toml',
        'apps/web/package.json',
        'apps/web/tsconfig.json',
        'apps/web/vitest.config.ts',
        'eslint.strict.config.mjs',
        'package.json',
        'pnpm-lock.yaml',
        'scripts/eslint/max-lines.mjs',
        'tools/name.ts',
        'tools/no-foo.mjs',
        'tsconfig.base.json',
    ]);
    expect(result.managed).toBe(false);
    expect(result.sources).toEqual(['apps/api', 'apps/web/src', 'tools']);
    expect(result.tests).toEqual(['apps/api/tests', 'apps/web/src', 'apps/web/tests/e2e']);
    expect(result.frameworks).toEqual([
        { path: 'apps/api', name: 'fastapi' },
        { path: 'apps/api', name: 'pytest' },
        { path: 'apps/web', name: 'next' },
        { path: 'apps/web', name: 'react' },
        { path: 'apps/web', name: 'vitest' },
    ]);
});

it('ADE-ONBOARD-02 gives equal projects one fingerprint regardless of location and order', async () => {
    await using first = await project(monorepo);
    await using second = await project(Object.fromEntries(Object.entries(monorepo).toReversed()));
    const result = inspectQuality(first.root);
    expect(result.fingerprint).toMatch(/^[\da-f]{64}$/u);
    expect(inspectQuality(second.root)).toEqual(result);
});

it('ADE-ONBOARD-02 detects edits, additions and removals of quality files only', async () => {
    await using env = await project(monorepo);
    const before = inspectQuality(env.root).fingerprint;
    await env.write('apps/web/src/page.tsx', 'export const changed = true;');
    await env.write('AGENTS.md', '# Guide');
    expect(inspectQuality(env.root).fingerprint).toBe(before);

    for (const file of ['apps/web/package.json', 'tools/name.ts', 'pnpm-lock.yaml'] as const) {
        await env.write(file, monorepo[file] + '\n');
        expect(inspectQuality(env.root).fingerprint, file).not.toBe(before);
        await env.write(file, monorepo[file]);
        expect(inspectQuality(env.root).fingerprint, file).toBe(before);
    }
    await env.write('apps/api/.flake8', '');
    expect(inspectQuality(env.root).fingerprint).not.toBe(before);
    await rm(path.join(env.root, 'apps/api/.flake8'));
    await rm(path.join(env.root, '.prettierrc'));
    expect(inspectQuality(env.root).fingerprint).not.toBe(before);
});

it('ADE-ONBOARD-02 reports ADE-managed quality settings and protects the profile', async () => {
    await using env = await project({ '.ade/quality.json': '{"version":1}' });
    const before = inspectQuality(env.root);
    expect(before).toMatchObject({ managed: true, files: ['.ade/quality.json'] });
    await env.write('.ade/quality.json', '{"version":1,"managed":{}}');
    expect(inspectQuality(env.root).fingerprint).not.toBe(before.fingerprint);
});

it('ADE-ONBOARD-02 ignores dependencies, outputs, other checkouts and private files', async () => {
    await using env = await project(monorepo);
    const before = inspectQuality(env.root);
    for (const folder of [
        'node_modules/pkg',
        'dist',
        'worktrees/feature',
        '.worktrees/feature',
        '.hidden',
        'apps/api/venv',
        'private',
        'credentials',
        'media',
    ]) {
        await env.write(folder + '/package.json', web);
        await env.write(folder + '/index.ts', 'export {};');
    }
    await env.write('checkout/.git', 'gitdir: elsewhere');
    await env.write('checkout/package.json', web);
    await env.write('.npmrc', '//registry.example.test/:_authToken=token');
    await env.write('.env', 'SECRET=token');
    expect(inspectQuality(env.root)).toEqual(before);
});

it('ADE-ONBOARD-02 reports linked settings without opening their targets', async () => {
    await using outside = await project({ 'eslint.config.mjs': 'export default [];' });
    await using env = await project({ 'package.json': '{}' });
    const target = path.join(outside.root, 'eslint.config.mjs');
    await symlink(target, path.join(env.root, 'eslint.config.mjs'));
    await symlink(outside.root, path.join(env.root, 'linked'));
    const before = inspectQuality(env.root);
    expect(before).toMatchObject({ files: ['package.json'], links: ['eslint.config.mjs'] });
    await outside.write('eslint.config.mjs', 'export default [{}];');
    expect(inspectQuality(env.root)).toEqual(before);
    await rm(path.join(env.root, 'eslint.config.mjs'));
    expect(inspectQuality(env.root).fingerprint).not.toBe(before.fingerprint);
});

it('ADE-ONBOARD-02 writes nothing, hides contents and accepts a broken manifest', async () => {
    await using env = await project({ 'package.json': '{ "description": "internal-note"' });
    const listed = await readdir(env.root, { recursive: true });
    const result = inspectQuality(env.root);
    expect(result.files).toEqual(['package.json']);
    expect(result.frameworks).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('internal-note');
    expect(JSON.stringify(result)).not.toContain(env.root);
    expect(await readdir(env.root, { recursive: true })).toEqual(listed);
});
