import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StructuredQuestion } from '@ade/ports';
import { ModelCli } from './cli.js';
import type { Question } from './question.js';
import * as sandbox from './sandbox.js';
import { CliStructured } from './structured.js';
import { LoginRequired } from './trouble.js';

type Run = (question: Question, signal: AbortSignal) => Promise<string>;
const run = vi.fn<Run>();
/** Answers in the place of a CLI. Everything around the call is real. */
class Pretended extends ModelCli {
    constructor() {
        super('CLAUDE');
    }
    protected signedIn(): Promise<void> {
        return Promise.resolve();
    }
    protected run(question: Question, signal: AbortSignal): Promise<string> {
        return run(question, signal);
    }
    protected answerOf(output: string): unknown {
        return JSON.parse(output);
    }
}
const text = { type: 'string' };
function object(properties: Record<string, unknown>, more: object = {}): Record<string, unknown> {
    const required = Object.keys(properties);
    return { type: 'object', properties, required, additionalProperties: false, ...more };
}
const group = { type: 'string', enum: ['core', 'knowledge'] };
// What scripts/code-map/explain.py of Academy-AX sends.
const schema = object({ 0: object({ title: text, group }) });
const good = { 0: { title: '자료 저장', group: 'core' } };
function ask(
    patch: Partial<StructuredQuestion> = {},
    signal?: AbortSignal
): Promise<Record<string, unknown>> {
    const question = { input: 'secret', schema, effort: 'low', timeoutMs: 5000, ...patch } as const;
    return new CliStructured(new Pretended()).ask(question, signal);
}
beforeEach(() => {
    vi.spyOn(sandbox, 'ensureConfinement').mockResolvedValue();
    run.mockReset().mockResolvedValue(JSON.stringify(good));
});
afterEach(() => {
    vi.restoreAllMocks();
});

it('AI-ASK-02 returns an answer that fits the nested schema', async () => {
    await expect(ask()).resolves.toEqual(good);
});
it.each([
    ['a missing property', { 0: { title: '자료 저장' } }],
    ['another property', { 0: { ...good[0], more: 'x' } }],
    ['another property instead', { 0: { title: '자료 저장', more: 'core' } }],
    ['a value outside the enum', { 0: { ...good[0], group: 'special' } }],
    ['a number for a string', { 0: { ...good[0], title: 1 } }],
    ['a list for an object', { 0: ['자료 저장', 'core'] }],
    ['an empty object', {}],
    ['a list', [good]],
    ['null', null],
])('AI-ASK-02 refuses %s', async (_name, answer) => {
    run.mockResolvedValue(JSON.stringify(answer));
    await expect(ask()).rejects.toThrow(/^CLAUDE_MALFORMED_RESPONSE$/u);
});
it.each([
    ['toString', text],
    ['constructor', object({})],
])('AI-ASK-02 does not take the inherited %s for a property of the answer', async (name, part) => {
    run.mockResolvedValue('{"other":"x"}');
    await expect(ask({ schema: object({ [name]: part }) })).rejects.toThrow(
        /^CLAUDE_MALFORMED_RESPONSE$/u
    );
});
it('AI-ASK-02 refuses an answer that names a prototype', async () => {
    run.mockResolvedValue('{"__proto__":{"a":"x"}}');
    await expect(ask({ schema: object({ a: text }) })).rejects.toThrow(
        /^CLAUDE_MALFORMED_RESPONSE$/u
    );
});

it('AI-ASK-03 sends a supported schema unchanged', async () => {
    await ask();
    expect(run.mock.calls[0]?.[0]).toEqual({
        input: 'secret',
        schema,
        effort: 'low',
        timeoutMs: 5000,
    });
});
it('AI-ASK-03 checks the answer against the schema that was sent', async () => {
    const changing = structuredClone(schema);
    run.mockImplementation(() => {
        changing['properties'] = {};
        return Promise.resolve(JSON.stringify(good));
    });
    await expect(ask({ schema: changing })).resolves.toEqual(good);
});
const itself: Record<string, unknown> = { type: 'object' };
itself['properties'] = { itself };
it.each<[string, Record<string, unknown>]>([
    ['a string at the root', text],
    ['no type', {}],
    ['open objects', object({ a: text }, { additionalProperties: true })],
    ['objects that do not say', object({ a: text }, { additionalProperties: undefined })],
    ['no required', object({ a: text }, { required: undefined })],
    ['an optional property', object({ a: text, b: text }, { required: ['a'] })],
    ['a required name without a property', object({ a: text }, { required: ['a', 'b'] })],
    ['a required name twice', object({ a: text, b: text }, { required: ['a', 'a'] })],
    ['an open object inside', object({ a: object({ b: text }, { additionalProperties: true }) })],
    ['a number', object({ a: { type: 'number' } })],
    ['a list', object({ a: { type: 'array', items: text } })],
    ['several types', object({ a: { type: ['string', 'null'] } })],
    ['an empty enum', object({ a: { type: 'string', enum: [] } })],
    ['a repeated value', object({ a: { type: 'string', enum: ['x', 'x'] } })],
    ['a number in an enum', object({ a: { type: 'string', enum: ['x', 1] } })],
    ['an enum without a type', object({ a: { enum: ['x'] } })],
    ['a length', object({ a: { type: 'string', minLength: 1 } })],
    ['a reference', object({ a: { $ref: '#' } })],
    ['alternatives', object({ a: text }, { anyOf: [] })],
    ['a description', object({ a: { type: 'string', description: 'secret' } })],
    ['a property that names a prototype', object({ ['__proto__']: text })],
    ['itself inside', itself],
    ['a value that is no JSON', object({ a: 1n })],
])('AI-ASK-03 refuses a schema with %s', async (_name, unsupported) => {
    await expect(ask({ schema: unsupported })).rejects.toThrow(/^UNSUPPORTED_ANSWER_SCHEMA$/u);
    expect(run).not.toHaveBeenCalled();
});

const limit = 65_536;
function only(value: string): Record<string, unknown> {
    return object({ a: { type: 'string', enum: [value] } });
}
/** An object schema of exactly so many bytes. */
function sized(bytes: number): Record<string, unknown> {
    return only('x'.repeat(bytes - Buffer.byteLength(JSON.stringify(only('')))));
}
it('AI-ASK-05 sends an input and a schema of 64 KiB each', async () => {
    const full = sized(limit);
    expect(Buffer.byteLength(JSON.stringify(full))).toBe(limit);
    const value = Object.values(full['properties'] as Record<string, { enum: string[] }>)[0];
    run.mockResolvedValue(JSON.stringify({ a: value?.enum[0] }));
    // Two bytes for each letter.
    await expect(ask({ input: 'é'.repeat(limit / 2), schema: full })).resolves.toHaveProperty('a');
});
it.each([
    ['input', { input: 'é'.repeat(limit / 2) + 'x' }],
    ['schema', { schema: sized(limit + 1) }],
])('AI-ASK-05 refuses one byte more of %s', async (_name, patch) => {
    await expect(ask(patch)).rejects.toThrow(/^MODEL_INPUT_TOO_LARGE$/u);
    expect(run).not.toHaveBeenCalled();
});

function untilStopped(_question: Question, signal: AbortSignal): Promise<string> {
    return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
            reject(new Error('secret'));
        });
    });
}
it('AI-ASK-06 tells a cancellation and a timeout apart', async () => {
    await expect(ask({}, AbortSignal.abort())).rejects.toThrow(/^CLAUDE_CANCELLED$/u);
    expect(run).not.toHaveBeenCalled();
    run.mockImplementation(untilStopped);
    const controller = new AbortController();
    const task = ask({}, controller.signal);
    await vi.waitFor(() => {
        expect(run).toHaveBeenCalled();
    });
    controller.abort();
    await expect(task).rejects.toThrow(/^CLAUDE_CANCELLED$/u);
    await expect(ask({ timeoutMs: 20 })).rejects.toThrow(/^CLAUDE_TIMEOUT$/u);
});
it('AI-ASK-06 reports a failing CLI and a missing login without any content', async () => {
    run.mockRejectedValueOnce(new Error('secret'));
    await expect(ask()).rejects.toThrow(/^CLAUDE_UNAVAILABLE$/u);
    run.mockRejectedValueOnce(new LoginRequired('CLAUDE_TOKEN_REQUIRED'));
    await expect(ask()).rejects.toThrow(/^CLAUDE_TOKEN_REQUIRED$/u);
});
