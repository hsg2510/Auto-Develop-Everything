interface Machine {
    /** The value by which the kernel tells the filter how a call was made. */
    readonly audit: number;
    readonly refused: readonly number[];
}
// The numbers of mount, memfd_create and fsopen. All of them make new writable places that ignore
// how the folder of the call was mounted.
const machines: Partial<Record<string, Machine>> = {
    x64: { audit: 0xc0_00_00_3e, refused: [165, 319, 430] },
    arm64: { audit: 0xc0_00_00_b7, refused: [40, 279, 430] },
};
const LOAD = 0x20;
const EQUAL = 0x15;
const AT_LEAST = 0x35;
const RETURN = 0x06;
const ALLOW = 0x7f_ff_00_00;
/** The call fails with ENOSYS, for which programs are prepared because old kernels do the same. */
const REFUSE = 0x00_05_00_26;
/** Calls of the x32 interface have numbers of their own. */
const X32 = 0x40_00_00_00;

type Step = readonly [code: number, yes: number, no: number, value: number];

/** A filter for `bwrap --seccomp` that keeps a program from making a place for new programs. */
export function filterFor(arch: string): Buffer {
    const machine = machines[arch];
    if (machine === undefined) throw new Error('No isolation on this processor');
    const { audit, refused } = machine;
    const count = refused.length;
    const steps: readonly Step[] = [
        [LOAD, 0, 0, 4],
        [EQUAL, 0, count + 3, audit],
        [LOAD, 0, 0, 0],
        [AT_LEAST, count + 1, 0, X32],
        ...refused.map((call, index): Step => [EQUAL, count - index, 0, call]),
        [RETURN, 0, 0, ALLOW],
        [RETURN, 0, 0, REFUSE],
    ];
    const filter = Buffer.alloc(steps.length * 8);
    for (const [index, [code, yes, no, value]] of steps.entries()) {
        filter.writeUInt16LE(code, index * 8);
        filter.writeUInt8(yes, index * 8 + 2);
        filter.writeUInt8(no, index * 8 + 3);
        filter.writeUInt32LE(value, index * 8 + 4);
    }
    return filter;
}
