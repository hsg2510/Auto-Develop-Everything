export const BWRAP = '/usr/bin/bwrap';

/** Numbers of the system calls that start a process or enter a namespace. */
interface Machine {
    readonly audit: number;
    readonly clone: number;
    readonly refused: readonly number[];
}
const machines: Readonly<Partial<Record<string, Machine>>> = {
    // fork, vfork, unshare
    x64: { audit: 0xc0_00_00_3e, clone: 56, refused: [57, 58, 272] },
    // unshare. The other two do not exist here.
    arm64: { audit: 0xc0_00_00_b7, clone: 220, refused: [97] },
};
const CLONE3 = 435;
const CLONE_THREAD = 0x1_00_00;
const X32 = 0x40_00_00_00;

const [LOAD, EQUAL, AT_LEAST, ANY_BIT, RETURN] = [0x20, 0x15, 0x35, 0x45, 0x06];
const [CALL, MACHINE, FIRST_ARGUMENT] = [0, 4, 16];
const KILL = 0x80_00_00_00;
const ALLOW = 0x7f_ff_00_00;
const EPERM = 0x00_05_00_01;
/** ENOSYS makes the C library start its threads with `clone`, whose flags a filter can read. */
const ENOSYS = 0x00_05_00_26;

/** One instruction: what to do, how many to skip if it holds or not, and its operand. */
type Step = readonly [code: number, yes: number, no: number, operand: number];

function answer(operand: number): Step {
    return [RETURN, 0, 0, operand];
}
function stepsFor(machine: Machine): readonly Step[] {
    return [
        [LOAD, 0, 0, MACHINE],
        [EQUAL, 1, 0, machine.audit],
        answer(KILL),
        [LOAD, 0, 0, CALL],
        [AT_LEAST, 0, 1, X32],
        answer(EPERM),
        ...machine.refused.flatMap((call): Step[] => [[EQUAL, 0, 1, call], answer(EPERM)]),
        [EQUAL, 0, 1, CLONE3],
        answer(ENOSYS),
        [EQUAL, 1, 0, machine.clone],
        answer(ALLOW),
        [LOAD, 0, 0, FIRST_ARGUMENT],
        [ANY_BIT, 1, 0, CLONE_THREAD],
        answer(EPERM),
        answer(ALLOW),
    ];
}
/** A seccomp filter that leaves threads and refuses processes, or nothing for an unknown machine. */
export function filterFor(arch: string): Uint8Array | undefined {
    const machine = machines[arch];
    if (!machine) return undefined;
    const steps = stepsFor(machine);
    // Both machines that are known store the lowest byte first.
    const bytes = Buffer.alloc(steps.length * 8);
    for (const [index, [code, yes, no, operand]] of steps.entries()) {
        const at = index * 8;
        bytes.writeUInt16LE(code, at);
        bytes.writeUInt8(yes, at + 2);
        bytes.writeUInt8(no, at + 3);
        bytes.writeUInt32LE(operand, at + 4);
    }
    return bytes;
}

/**
 * An empty computer with nothing but Node.js, the libraries of the system and the folder, all of
 * them read-only. Every namespace is required: Bubblewrap ends where it cannot make one.
 */
export function bubblewrap(bin: string, scope: string): readonly string[] {
    const libraries = ['/usr/lib', '/usr/lib64', '/lib', '/lib64', '/etc/ld.so.cache'];
    return [
        ...['user', 'pid', 'net', 'ipc', 'uts'].map((name) => '--unshare-' + name),
        '--die-with-parent',
        '--new-session',
        '--cap-drop',
        'ALL',
        // Distributions differ in which of them exist. Without the right ones nothing starts.
        ...libraries.flatMap((file) => ['--ro-bind-try', file, file]),
        '--dev-bind',
        '/dev/null',
        '/dev/null',
        '--proc',
        '/proc',
        '--ro-bind',
        bin,
        bin,
        '--ro-bind',
        scope,
        scope,
        '--remount-ro',
        '/',
        '--chdir',
        scope,
        // The fourth file descriptor that `started` opens.
        '--seccomp',
        '3',
    ];
}
