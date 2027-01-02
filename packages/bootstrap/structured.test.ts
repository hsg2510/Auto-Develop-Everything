import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StructuredRequest } from '@ade/contracts';
import type { StructuredModelPort } from '@ade/ports';
import { askStructured } from './structured.js';

const asked = vi.hoisted(() => ({
    claude: vi.fn<StructuredModelPort['ask']>(),
    codex: vi.fn<StructuredModelPort['ask']>(),
}));
vi.mock('@ade/claude-cli', () => ({
    ClaudeStructured: class {
        ask = asked.claude;
    },
}));
vi.mock('@ade/codex-cli', () => ({
    CodexStructured: class {
        ask = asked.codex;
    },
}));

const schema = { type: 'object', properties: {}, required: [], additionalProperties: false };
const request = { input: 'secret', schema };
beforeEach(() => {
    vi.stubEnv('ADE_AI_PROVIDER', 'codex');
    asked.claude.mockReset().mockResolvedValue({ from: 'claude' });
    asked.codex.mockReset().mockResolvedValue({ from: 'codex' });
});
afterEach(() => {
    vi.unstubAllEnvs();
});
/** Programs without types can pass anything. */
function send(options: object): Promise<Record<string, unknown>> {
    return askStructured({ ...request, ...options } as StructuredRequest);
}

it.each([
    [{}, 'claude'],
    [{ provider: 'claude' }, 'claude'],
    [{ provider: 'codex' }, 'codex'],
])('AI-ASK-01 asks for %j only %s', async (options, from) => {
    await expect(send(options)).resolves.toEqual({ from });
    expect(asked.claude.mock.calls.length + asked.codex.mock.calls.length).toBe(1);
});
it('AI-ASK-01 asks nobody else if the provider fails', async () => {
    asked.claude.mockRejectedValue(new Error('CLAUDE_UNAVAILABLE'));
    await expect(send({})).rejects.toThrow(/^CLAUDE_UNAVAILABLE$/u);
    expect(asked.codex).not.toHaveBeenCalled();
});

it('AI-ASK-04 fills in the effort and the timeout and passes what was chosen', async () => {
    await send({});
    expect(asked.claude.mock.lastCall?.[1]).toBeUndefined();
    const usual = { input: 'secret', schema, effort: 'low', timeoutMs: 120_000 };
    expect(asked.claude.mock.lastCall?.[0]).toEqual(usual);
    const { signal } = new AbortController();
    const chosen = { effort: 'medium', timeoutMs: 180_000 };
    await send({ ...chosen, signal });
    expect(asked.claude.mock.lastCall?.[0]).toEqual({ ...usual, ...chosen });
    expect(asked.claude.mock.lastCall?.[1]).toBe(signal);
});
it.each([
    ['another provider', { provider: 'gemini' }],
    ['null for a provider', { provider: null }],
    ['no input', { input: undefined }],
    ['a blank input', { input: ' \n' }],
    ['no schema', { schema: undefined }],
    ['a list for a schema', { schema: [] }],
    ['another effort', { effort: 'high' }],
    ['no time', { timeoutMs: 0 }],
    ['half a millisecond', { timeoutMs: 1.5 }],
    ['too much time', { timeoutMs: 900_001 }],
    ['something else for a signal', { signal: {} }],
    ['an unknown option', { timeout: 5 }],
])('AI-ASK-01 AI-ASK-04 refuses %s before anybody is asked', async (_name, options) => {
    await expect(send(options)).rejects.toThrow(/^INVALID_STRUCTURED_REQUEST$/u);
    expect(asked.claude).not.toHaveBeenCalled();
    expect(asked.codex).not.toHaveBeenCalled();
});
