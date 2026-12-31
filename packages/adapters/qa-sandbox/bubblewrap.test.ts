import type { Json } from '@ade/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { filterFor } from './bubblewrap.js';
import { SandboxedChecks } from './index.js';
import * as launch from './launch.js';

vi.mock(import('./launch.js'), async (original) => ({ ...(await original()) }));
afterEach(() => {
    vi.restoreAllMocks();
});

/** What the kernel does with a filter, for the instructions that the filter uses. */
function verdict(filter: Uint8Array, call: { nr: number; machine: number; flags?: number }) {
    const { nr, machine, flags = 0 } = call;
    const data = new Map([
        [0, nr],
        [4, machine],
        [16, flags],
    ]);
    const view = Buffer.from(filter);
    let value = 0;
    for (let at = 0; at < view.length; at += 8) {
        const operand = view.readUInt32LE(at + 4);
        const code = view.readUInt16LE(at);
        if (code === 0x06) return operand;
        if (code === 0x20) value = data.get(operand) ?? Number.NaN;
        else {
            const holds = new Map([
                [0x15, value === operand],
                [0x35, value >= operand],
                [0x45, (value & operand) !== 0],
            ]).get(code);
            if (holds === undefined) throw new Error('unknown instruction');
            at += 8 * view.readUInt8(at + (holds ? 2 : 3));
        }
    }
    throw new Error('no verdict');
}
const allowed = 0x7f_ff_00_00;
const refused = 0x5_00_00 + 1;
const absent = 0x5_00_00 + 38;
const killed = 0x80_00_00_00;
const thread = 0x3d_0f_00;
const x64 = 0xc0_00_00_3e;
const arm64 = 0xc0_00_00_b7;
it.each([
    ['x64', 'read', { nr: 0, machine: x64 }, allowed],
    ['x64', 'execve, which Bubblewrap itself needs', { nr: 59, machine: x64 }, allowed],
    ['x64', 'clone of a thread', { nr: 56, machine: x64, flags: thread }, allowed],
    ['x64', 'clone of a process', { nr: 56, machine: x64, flags: 17 }, refused],
    ['x64', 'clone3', { nr: 435, machine: x64 }, absent],
    ['x64', 'fork', { nr: 57, machine: x64 }, refused],
    ['x64', 'vfork', { nr: 58, machine: x64 }, refused],
    ['x64', 'unshare', { nr: 272, machine: x64 }, refused],
    ['x64', 'fork by its other number', { nr: 0x40_00_00_00 + 57, machine: x64 }, refused],
    ['x64', 'a call in the form of 32 bits', { nr: 2, machine: 0x40_00_00_03 }, killed],
    ['arm64', 'read', { nr: 63, machine: arm64 }, allowed],
    ['arm64', 'clone of a thread', { nr: 220, machine: arm64, flags: thread }, allowed],
    ['arm64', 'clone of a process', { nr: 220, machine: arm64, flags: 17 }, refused],
    ['arm64', 'clone3', { nr: 435, machine: arm64 }, absent],
    ['arm64', 'unshare', { nr: 97, machine: arm64 }, refused],
    ['arm64', 'a call of another machine', { nr: 57, machine: x64 }, killed],
])('QA-AGENT-14 decides on Linux %s about %s', (arch, _name, call, expected) => {
    const filter = filterFor(arch);
    expect(filter && verdict(filter, call)).toBe(expected);
});
it('QA-AGENT-14 hands the filter over completely and lets the program end', async () => {
    const filter = filterFor('x64');
    const child = launch.started({
        cwd: '/',
        program: process.execPath,
        args: ['-e', "process.stdout.write(require('node:fs').readFileSync(3).toString('hex'))"],
        ...(filter && { filter }),
    });
    let text = '';
    child.stdout?.on('data', (chunk) => {
        text += String(chunk);
    });
    const code = await new Promise((resolve) => child.on('close', resolve));
    expect([code, text]).toEqual([0, filter && Buffer.from(filter).toString('hex')]);
});
it('QA-AGENT-25 refuses to run anything where Bubblewrap cannot build a sandbox', async () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
    vi.spyOn(launch, 'confinable').mockReturnValue(true);
    // It ends without having started Node.js, as Bubblewrap does without its namespaces.
    const filter = new Uint8Array(8);
    const broken = { cwd: '/', program: '/usr/bin/false', args: [], filter };
    const confined = vi.spyOn(launch, 'confined').mockReturnValue(broken);
    const host = new SandboxedChecks({ observeMs: 3000, judgeMs: 1500 });
    await expect(host.ready()).rejects.toThrow(/^sandbox-unavailable$/u);
    expect(confined).toHaveBeenCalledOnce();
    const use = vi.fn(() => Promise.resolve<Json>(null));
    const seen = await host.observe('/', 'one', { use }, new AbortController().signal);
    expect(seen).toMatchObject({ status: 'failed' });
    expect(use).not.toHaveBeenCalled();
});
