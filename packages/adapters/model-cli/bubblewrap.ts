import { existsSync, realpathSync, writeFileSync } from 'node:fs';
import { arch } from 'node:os';
import path from 'node:path';
import { filterFor } from './seccomp.js';

/** The program of the distribution. One that lies elsewhere in the PATH is never started. */
export const BWRAP = '/usr/bin/bwrap';
// The loader looks for these in the folders of its distribution. Whole folders would bring along
// programs, and for example the packages that npm installed for all users.
const folders = [
    '/lib64',
    '/usr/lib64',
    '/lib',
    '/usr/lib',
    '/lib/x86_64-linux-gnu',
    '/usr/lib/x86_64-linux-gnu',
    '/lib/aarch64-linux-gnu',
    '/usr/lib/aarch64-linux-gnu',
];
const libraries = [
    'ld-linux-x86-64.so.2',
    'ld-linux-aarch64.so.1',
    'libc.so.6',
    'libm.so.6',
    'libdl.so.2',
    'librt.so.1',
    'libpthread.so.0',
    'libresolv.so.2',
    'libnss_dns.so.2',
    'libnss_files.so.2',
    'libgcc_s.so.1',
    'ld-musl-x86_64.so.1',
    'ld-musl-aarch64.so.1',
    'libc.musl-x86_64.so.1',
    'libc.musl-aarch64.so.1',
];
// What the programs that prepare the folder need besides, depending on the distribution.
const helperLibraries = [
    'libmount.so.1',
    'libblkid.so.1',
    'libuuid.so.1',
    'libselinux.so.1',
    'libpcre2-8.so.0',
    'libpcre.so.3',
    'libcap.so.2',
    'libeconf.so.0',
    'libtinfo.so.6',
    'libreadline.so.8',
    'libncursesw.so.6',
];
// Names of hosts and the public certificates. Private keys lie beside these folders.
const network = [
    '/etc/hosts',
    '/etc/nsswitch.conf',
    '/etc/resolv.conf',
    '/etc/ssl/certs',
    '/etc/ssl/cert.pem',
    '/etc/ssl/ca-bundle.pem',
    '/etc/pki/tls/certs',
    '/etc/pki/tls/cert.pem',
    '/etc/pki/ca-trust/extracted',
    '/etc/ca-certificates/extracted',
    '/usr/share/ca-certificates',
    '/usr/local/share/ca-certificates',
    '/var/lib/ca-certificates',
];

const helpers = ['/bin/sh', '/bin/mount', BWRAP];
// Single devices, because `--dev` would add a shared memory folder in which programs can start.
const devices = ['/dev/null', '/dev/zero', '/dev/full', '/dev/random', '/dev/urandom'].flatMap(
    (device) => ['--dev-bind', device, device]
);
const FILTER = '.ade-seccomp';
// bwrap cannot forbid to start programs from a folder, but it keeps what a mount already forbids.
// The first bwrap therefore only holds these programs of the system, which change the mount of the
// folder. They get only the rights for that. The CLI runs without any in the second bwrap.
const prepare = [
    'folder=$1',
    'shift',
    '/bin/mount -o remount,bind,noexec,nosuid,nodev "$folder" "$folder"',
    `exec ${BWRAP} "$@" 3<"$folder/${FILTER}"`,
].join(' && ');
// The user 0 is the user of ADE outside of the namespace. `mount` refuses to work for any other.
// Since Linux 5.12 only a process with CAP_SETFCAP may map the user 0 into a further namespace, which
// the second bwrap does. CAP_SETUID and CAP_SETGID do not replace it. See user_namespaces(7).
const outer =
    '--unshare-user --unshare-pid --uid 0 --gid 0 --cap-drop ALL --cap-add CAP_SYS_ADMIN --cap-add CAP_SETFCAP --die-with-parent --proc /proc --dir /tmp';
// The processes of the user are already out of sight. A second /proc could not be mounted by root.
const inner =
    '--unshare-user --unshare-ipc --unshare-uts --unshare-cgroup-try --die-with-parent --new-session --uid 1000 --gid 1000 --cap-drop ALL --seccomp 3 --bind /proc /proc';

function present(names: readonly string[]): string[] {
    return folders
        .flatMap((folder) => names.map((name) => folder + '/' + name))
        .filter((file) => existsSync(file));
}
/** Each file appears at its usual place, even if that is a link to a place that stays hidden. */
function shown(files: readonly string[], source: (file: string) => string): string[] {
    return files.flatMap((file) => ['--ro-bind', source(file), file]);
}
/** All that can be written is the folder. */
function ending(cwd: string): string[] {
    return ['--bind', cwd, cwd, '--remount-ro', '/', '--chdir', cwd, '--'];
}
/**
 * The arguments before the program to confine. Both levels start with an empty file system and add
 * single files, so whatever is not listed does not exist. Only the network is shared. Secrets
 * belong in the environment, because everybody on the computer can read these arguments.
 */
export function bubblewrap(cwd: string, files: readonly string[]): string[] {
    writeFileSync(path.join(cwd, FILTER), filterFor(arch()), { mode: 0o600 });
    const needed = [...present(libraries), ...network.filter((file) => existsSync(file)), ...files];
    const added = [...helpers, ...present(helperLibraries)].filter((file) => existsSync(file));
    const visible = [...new Set([...added, ...needed])];
    return [
        ...outer.split(' '),
        ...devices,
        ...shown(visible, (file) => realpathSync(file)),
        ...ending(cwd),
        '/bin/sh',
        '-c',
        prepare,
        'sh',
        cwd,
        ...inner.split(' '),
        ...devices,
        ...shown(needed, (file) => file),
        ...ending(cwd),
    ];
}
