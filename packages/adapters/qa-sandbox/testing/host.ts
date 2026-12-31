import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';

/**
 * What this computer lets anybody do. Nothing here comes from the code under test: if that code
 * fails where the computer allows a sandbox, its tests fail instead of being skipped. Where the
 * computer forbids one, the tests expect a refusal, so a wrong answer here is noticed as well.
 */
export type Host = 'works' | 'blocked' | 'absent';

const program = '/usr/bin/bwrap';
const alone = '--unshare-user --unshare-pid --unshare-net --unshare-ipc --unshare-uts'.split(' ');
/** Nothing that a test starts may change a file of the computer. */
const unchanged = '--die-with-parent --ro-bind / / --dev /dev'.split(' ');
// Only what a mount and a sandbox inside of this one take. They count for this sandbox alone.
const mounting =
    '--unshare-user --unshare-pid --uid 0 --gid 0 --cap-add CAP_SYS_ADMIN --cap-add CAP_SETFCAP'.split(
        ' '
    );

function ask(works: () => boolean): Host {
    if (process.platform === 'darwin') return 'works';
    const known = process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch);
    if (!known || !existsSync(program)) return 'absent';
    return works() ? 'works' : 'blocked';
}
function succeeds(args: readonly string[]): boolean {
    return spawnSync(program, args, { stdio: 'ignore', timeout: 10_000 }).status === 0;
}

/** Whether generated checks can be confined: a process without network, users and neighbours. */
export function hostForChecks(): Host {
    return ask(() => succeeds([...alone, ...unchanged, '--proc', '/proc', '/bin/true']));
}
/** Whether a provider can be confined: it needs a mount of its own and a sandbox inside of it. */
export function hostForProviders(): Host {
    return ask(() => {
        const folder = mkdtempSync('/tmp/ade-host-');
        const script = [
            '/bin/mount --bind "$1" "$1"',
            '/bin/mount -o remount,bind,noexec,nosuid,nodev "$1"',
            `exec ${program} --unshare-user --uid 1000 --gid 1000 --cap-drop ALL ${unchanged.join(' ')} /bin/true`,
        ].join(' && ');
        try {
            // The inner user namespace needs a writable UID map in its own process namespace.
            const before = [...mounting, ...unchanged, '--proc', '/proc', '--bind', folder, folder];
            return succeeds([...before, '/bin/sh', '-c', script, 'sh', folder]);
        } finally {
            rmSync(folder, { recursive: true, force: true });
        }
    });
}

export interface Command {
    readonly program: string;
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, string>>;
}
/**
 * The same Node.js command where Bubblewrap exists and always fails. On Linux another program lies
 * in its place, for this command alone, which can write to nothing but the folder and an empty
 * /tmp. macOS stands for a Linux without the program.
 */
export function withBrokenBubblewrap(folder: string, args: readonly string[]): Command {
    const node = process.execPath;
    if (process.platform === 'darwin') {
        const linux = 'Object.defineProperty(process,"platform",{value:"linux"})';
        const url = 'data:text/javascript,' + encodeURIComponent(linux);
        return { program: node, args, env: { NODE_OPTIONS: '--import=' + url } };
    }
    if (hostForChecks() !== 'works') return { program: node, args, env: {} };
    const repository = process.cwd();
    const places = [
        '--tmpfs',
        '/tmp',
        '--ro-bind',
        repository,
        repository,
        '--bind',
        folder,
        folder,
        '--ro-bind',
        '/usr/bin/false',
        program,
    ];
    return { program, args: [...unchanged, ...places, node, ...args], env: { TMPDIR: '/tmp' } };
}
