import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { arch, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execute } from '@ade/model-cli';
import { isolated, nativeCodex } from './sandbox.js';

// Asks bwrap without the help of ADE, so a mistake of ADE cannot skip the tests that would find it.
const usable =
    process.platform === 'darwin' ||
    spawnSync('/usr/bin/bwrap', [
        '--unshare-user',
        '--unshare-pid',
        '--ro-bind',
        '/',
        '/',
        '--proc',
        '/proc',
        '/bin/true',
    ]).status === 0;
let folder = '';
beforeEach(async () => {
    folder = await realpath(await mkdtemp(path.join(tmpdir(), 'ade-codex-test-')));
});
afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
});

it.skipIf(!usable)(
    'AI-PROVIDER-10 AI-PROVIDER-17 shows Codex its login and schema, but nothing beside them',
    async () => {
        const auth = path.join(folder, 'auth.json');
        await writeFile(auth, 'login');
        await writeFile(path.join(folder, 'history.jsonl'), 'private');
        await mkdir(path.join(folder, 'bin'));
        await symlink('/bin/cat', path.join(folder, 'bin/codex'));
        vi.stubEnv('PATH', path.join(folder, 'bin'));
        const signal = AbortSignal.timeout(5000);
        const read = (file: string) =>
            isolated(
                (launch) => execute({ ...launch, args: [...launch.args, file] }, '', signal),
                { type: 'object' },
                auth
            );
        await expect(read('auth.json')).resolves.toBe('login');
        await expect(read('schema.json')).resolves.toBe('{"type":"object"}');
        for (const file of [
            path.join(folder, 'history.jsonl'),
            path.join(import.meta.dirname, 'index.ts'),
            ...(process.platform === 'linux' ? ['/etc/passwd', '/usr/bin/env'] : []),
        ])
            await expect(read(file)).rejects.toThrow('MODEL_EXIT');
    }
);

const cpu = arch() === 'arm64' ? 'aarch64' : 'x86_64';
it.each([
    ['linux', `vendor/${cpu}-unknown-linux-musl/bin/codex`],
    ['darwin', `vendor/${cpu}-apple-darwin/bin/codex`],
] as const)('AI-PROVIDER-19 finds the program of the npm package on %s', async (system, file) => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue(system);
    const owner = path.join(folder, 'lib/node_modules/@openai/codex');
    const command = path.join(owner, 'bin/codex.js');
    await mkdir(path.dirname(command), { recursive: true });
    await writeFile(command, '');
    await mkdir(path.join(folder, 'bin'));
    await symlink(command, path.join(folder, 'bin/codex'));
    vi.stubEnv('PATH', path.join(folder, 'bin'));
    // The launcher needs Node.js, which the isolation does not show.
    expect(() => nativeCodex()).toThrow();
    const own = path.join(owner, file);
    await mkdir(path.dirname(own), { recursive: true });
    await writeFile(own, '');
    expect(nativeCodex()).toBe(own);
    const native = path.join(owner, `node_modules/@openai/codex-${system}-${arch()}`, file);
    await mkdir(path.dirname(native), { recursive: true });
    await writeFile(native, '');
    expect(nativeCodex()).toBe(native);
});
