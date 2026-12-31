import { expect, it } from 'vitest';
import { filterFor } from './seccomp.js';

/** Decides like the kernel, for the few instructions that the filter uses. */
function decide(filter: Buffer, audit: number, call: number): number {
    let value = 0;
    for (let at = 0; at < filter.length; at += 8) {
        const code = filter.readUInt16LE(at);
        const operand = filter.readUInt32LE(at + 4);
        if (code === 0x06) return operand;
        if (code === 0x20) value = operand === 4 ? audit : call;
        else {
            const holds = code === 0x15 ? value === operand : value >= operand;
            at += 8 * filter.readUInt8(at + (holds ? 2 : 3));
        }
    }
    throw new Error('The filter has no end');
}
const allowed = 0x7f_ff_00_00;
const refused = 0x00_05_00_26;
const x64 = 0xc0_00_00_3e;
const arm64 = 0xc0_00_00_b7;

it.each([
    ['x64', x64, 'execve', 59, allowed],
    ['x64', x64, 'write', 1, allowed],
    ['x64', x64, 'mount', 165, refused],
    ['x64', x64, 'memfd_create', 319, refused],
    ['x64', x64, 'fsopen', 430, refused],
    ['x64', x64, 'mount of x32', 0x40_00_00_a5, refused],
    ['x64', 0x40_00_00_03, 'any call of i386', 21, refused],
    ['arm64', arm64, 'execve', 221, allowed],
    ['arm64', arm64, 'mount', 40, refused],
    ['arm64', arm64, 'memfd_create', 279, refused],
    ['arm64', arm64, 'fsopen', 430, refused],
])('AI-PROVIDER-17 the filter for %s (%i) judges %s', (arch, audit, _name, call, verdict) => {
    expect(decide(filterFor(arch), audit, call)).toBe(verdict);
});
it('AI-PROVIDER-18 has no filter for an unknown processor', () => {
    expect(() => filterFor('riscv64')).toThrow('No isolation on this processor');
});
