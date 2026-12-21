import { expect, it, vi } from 'vitest';
import * as sandbox from './sandbox.js';
import type { AnalysisInput } from '@ade/ports';
import { prompt, parse } from './messages.js';
import { flags, execute, runCodex } from './process.js';
import { CodexCliAdapter } from './index.js';

const input: AnalysisInput = {
    serviceId: 'private',
    stateId: 'state',
    candidates: [
        {
            id: 'c1',
            name: 'List',
            role: 'button',
            kind: 'click',
            context: 'nav',
        },
    ],
    knownFeatures: [],
    changes: [],
};
const result = {
    proposals: [
        {
            candidateId: 'c1',
            name: 'Show list',
            category: 'Read',
            expectedEffect: 'List appears',
            mergeWith: null,
        },
    ],
    nextActionIds: ['c1'],
};
function event(text: string, type = 'agent_message'): string {
    return JSON.stringify({ type: 'item.completed', item: { type, text } }) + '\n';
}
const answer = event(JSON.stringify(result));
const done = JSON.stringify({ type: 'turn.completed' });

it('parses the final Codex message only after a successful turn', () => {
    const events = event('progress', 'reasoning') + event('working') + answer + done;
    expect(parse(events)).toEqual(result);
});
it.each([
    answer,
    answer + JSON.stringify({ type: 'turn.failed' }),
    answer + done + '\n' + answer,
    answer + event('}') + done,
    'broken',
    event('secret data') + done,
    event('x'.repeat(65_537)) + done,
    event(JSON.stringify({ ...result, code: 'ls' })) + done,
    event(JSON.stringify({ ...result, nextActionIds: Array.from({ length: 51 }, () => 'c1') })) +
        done,
    event('ignored', 'command_execution') + answer + done,
])(
    'rejects invalid, oversized, tool-invoking and incomplete streams without logging content %#',
    (stream) => {
        expect(() => parse(stream)).toThrow(/^CODEX_MALFORMED_RESPONSE$/u);
    }
);

it('separates observations from CLI arguments and omits local scope, URLs and images', () => {
    const full = {
        ...({ id: 'c1', name: '--image', role: 'button', kind: 'click', context: 'nav' } as const),
        href: 'https://private.test',
    };
    const stdin = prompt({ ...input, candidates: [full] });
    expect(stdin).not.toContain('private');
    expect(stdin).toContain('--image');
    expect(flags).not.toContain('--image');
    expect(flags).toContain('shell_tool');
    expect(flags).toContain('--ignore-user-config');
    expect(flags).toContain('--output-schema');
    expect(flags.at(-1)).toBe('-');
    expect(() => prompt({ ...input, changes: ['x'.repeat(65_537)] })).toThrow(
        'CODEX_INPUT_TOO_LARGE'
    );
});
it('sends JSON on stdin and handles child failure and cancellation using a local test process', async () => {
    const launch = {
        cwd: process.cwd(),
        program: process.execPath,
        args: ['-e', 'process.stdin.pipe(process.stdout)', '--'],
        env: {},
    };
    const signal = AbortSignal.timeout(5000);
    const stdin = prompt(input);
    await expect(execute(launch, stdin, signal)).resolves.toBe(stdin);
    await expect(
        execute({ ...launch, args: ['-e', 'process.exit(1)', '--'] }, stdin, signal)
    ).rejects.toThrow('CODEX_EXIT');
    const controller = new AbortController();
    const task = execute(
        { ...launch, args: ['-e', 'setTimeout(()=>{},10000)', '--'] },
        stdin,
        controller.signal
    );
    controller.abort();
    await expect(task).rejects.toThrow('CODEX_EXIT');
    await expect(new CodexCliAdapter().propose(input, controller.signal)).rejects.toThrow(
        'CODEX_CANCELLED'
    );
});

it('returns a safe timeout code without exposing model input', async () => {
    const fake = vi.spyOn(sandbox, 'isolated').mockImplementationOnce((run) =>
        run({
            cwd: process.cwd(),
            program: process.execPath,
            args: ['-e', 'setTimeout(()=>{},10000)', '--'],
            env: {},
        })
    );
    try {
        await expect(runCodex('secret', 10)).rejects.toThrow(/^CODEX_TIMEOUT$/u);
    } finally {
        fake.mockRestore();
    }
});
