import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { confine, ensureConfinement, inFolder, probe, seatbelt } from './sandbox.js';
import { SetupRequired } from './trouble.js';

afterEach(() => {
    vi.restoreAllMocks();
});

it.skipIf(process.platform !== 'darwin')(
    'the OS permits the isolated schema but blocks repository files and sibling directories',
    async () => {
        const dir = await mkdtemp('/private/tmp/ade-sandbox-test-');
        try {
            const sample = path.join(dir, 'schema.json');
            await writeFile(sample, 'example');
            const read = (target: string) =>
                spawnSync(
                    '/usr/bin/sandbox-exec',
                    [
                        '-D',
                        'BIN=/bin/cat',
                        '-D',
                        'SCOPE=' + dir,
                        '-p',
                        seatbelt,
                        '/bin/cat',
                        target,
                    ],
                    { encoding: 'utf8', cwd: dir, env: {} }
                );
            expect(read(sample).stdout).toBe('example');
            const blocked = read(path.join(import.meta.dirname, 'index.ts'));
            expect(blocked.status).toBe(1);
            expect(blocked.stdout).toBe('');
            expect(blocked.stderr).toContain('Operation not permitted');
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    }
);

function on(platform: NodeJS.Platform): void {
    vi.spyOn(process, 'platform', 'get').mockReturnValue(platform);
}
/** What follows each use of an option, for example source and target of a mount. */
function uses(args: readonly string[], option: string, count: number): string[][] {
    return args.flatMap((arg, at) => (arg === option ? [args.slice(at + 1, at + 1 + count)] : []));
}
it('AI-PROVIDER-17 shows the CLI on Linux single files, its folder and the network', async () => {
    on('linux');
    await inFolder((cwd) => {
        const env = { TOKEN: 'token-value' };
        const launch = confine({ cwd, bin: '/bin/cat', env, readable: '/bin/ls' });
        expect(launch.program).toBe('/usr/bin/bwrap');
        expect(launch.env).toMatchObject({ HOME: cwd, TMPDIR: cwd, TOKEN: 'token-value' });
        expect(launch.args.join(' ')).not.toContain('token-value');
        // The second bwrap holds the CLI. The first one only prepares the folder.
        const args = launch.args.slice(launch.args.indexOf('sh') + 1);
        expect(args[0]).toBe(cwd);
        expect(args.slice(-2)).toEqual(['--', '/bin/cat']);
        expect(args).toEqual(
            expect.arrayContaining(['--unshare-ipc', '--die-with-parent', '--new-session'])
        );
        expect(uses(args, '--cap-drop', 1)).toEqual([['ALL']]);
        expect(args).not.toContain('--cap-add');
        expect(uses(args, '--bind', 2)).toEqual([
            ['/proc', '/proc'],
            [cwd, cwd],
        ]);
        const files = uses(args, '--ro-bind', 2).map(([, target]) => target);
        expect(files).toEqual(expect.arrayContaining(['/bin/cat', '/bin/ls']));
        for (const broad of [
            '/',
            '/etc',
            '/usr',
            '/usr/bin',
            '/usr/lib',
            '/lib',
            '/bin/sh',
            '/bin/mount',
        ])
            expect(files).not.toContain(broad);
        // This option would add a folder in which programs can be written and started.
        expect(args).not.toContain('--dev');
        return Promise.resolve();
    });
});
it('AI-PROVIDER-17 prepares the folder without the files and rights of the user', async () => {
    on('linux');
    await inFolder((cwd) => {
        const { args } = confine({ cwd, bin: '/bin/cat', env: {} });
        const outer = args.slice(0, args.indexOf('/bin/sh', args.indexOf('--')));
        expect(uses(outer, '--cap-drop', 1)).toEqual([['ALL']]);
        expect(uses(outer, '--cap-add', 1)).toEqual([['CAP_SYS_ADMIN'], ['CAP_SETFCAP']]);
        expect(uses(outer, '--bind', 2)).toEqual([[cwd, cwd]]);
        const targets = uses(outer, '--ro-bind', 2).map(([, target]) => target);
        expect(targets).toEqual(expect.arrayContaining(['/bin/sh', '/bin/cat']));
        for (const broad of ['/', '/etc', '/usr', '/home', '/root', '/etc/passwd'])
            expect(targets).not.toContain(broad);
        const devices = uses(outer, '--dev-bind', 2).map(([, target]) => target ?? '');
        expect(devices.every((device) => device.startsWith('/dev/'))).toBe(true);
        return Promise.resolve();
    });
});
it('AI-PROVIDER-17 forbids programs in the folder before the CLI starts', async () => {
    on('linux');
    await inFolder((cwd) => {
        const { args } = confine({ cwd, bin: '/bin/cat', env: {} });
        const script = args[args.indexOf('-c') + 1] ?? '';
        const forbids = script.indexOf('remount,bind,noexec');
        expect(forbids).toBeGreaterThan(0);
        expect(script.indexOf('exec /usr/bin/bwrap')).toBeGreaterThan(forbids);
        // A step that fails ends the script.
        expect(script).not.toMatch(/;|\|\|/u);
        return Promise.resolve();
    });
});
it.each(['/usr/bin/no-such-bwrap', '/usr/bin/false'])(
    'AI-PROVIDER-18 refuses to go on if %s stands for bwrap',
    async (program) => {
        const checked = probe(undefined, program);
        await expect(checked).rejects.toThrow(/^MODEL_SANDBOX_UNAVAILABLE$/u);
        await expect(checked).rejects.toBeInstanceOf(SetupRequired);
    }
);
it('AI-PROVIDER-18 does not blame the computer if the caller gave up', async () => {
    await inFolder(async (cwd) => {
        const slow = path.join(cwd, 'slow');
        await writeFile(slow, '#!/bin/sh\nexec sleep 10\n', { mode: 0o755 });
        const checked = probe(AbortSignal.timeout(50), slow);
        await expect(checked).rejects.toThrow(/^MODEL_EXIT$/u);
        await expect(checked).rejects.not.toBeInstanceOf(SetupRequired);
    });
});
const linux = process.platform === 'linux';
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
it.skipIf(!linux || !usable)('AI-PROVIDER-18 can confine on a Linux with bwrap', async () => {
    await expect(ensureConfinement()).resolves.toBeUndefined();
});
it.skipIf(!linux || usable)(
    'AI-PROVIDER-18 refuses a Linux where bwrap is missing or forbidden',
    async () => {
        await expect(ensureConfinement()).rejects.toThrow(/^MODEL_SANDBOX_UNAVAILABLE$/u);
    }
);
it('AI-PROVIDER-14 confines nothing on other systems', async () => {
    on('win32');
    await expect(ensureConfinement()).rejects.toThrow('No isolation on this system');
});
it('AI-PROVIDER-17 removes the folder of a call that failed', async () => {
    let used = '';
    const failing = inFolder((cwd) => {
        used = cwd;
        return Promise.reject(new Error('Failed'));
    });
    await expect(failing).rejects.toThrow('Failed');
    expect(path.basename(used)).toMatch(/^ade-model-/u);
    expect(existsSync(used)).toBe(false);
});
