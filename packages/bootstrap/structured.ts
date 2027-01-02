import { structuredRequestSchema, type Provider, type StructuredRequest } from '@ade/contracts';
import type { StructuredModelPort } from '@ade/ports';
import { DEFAULT_PROVIDER } from './providers.js';

const models: Readonly<Record<Provider, () => Promise<StructuredModelPort>>> = {
    async claude() {
        const { ClaudeStructured } = await import('@ade/claude-cli');
        return new ClaudeStructured();
    },
    async codex() {
        const { CodexStructured } = await import('@ade/codex-cli');
        return new CodexStructured();
    },
};

/**
 * Asks the installed Claude or Codex CLI one question and resolves with an answer that fits the
 * schema. Rejects with an `Error` whose message is a bare code, e.g. `CLAUDE_TIMEOUT`.
 */
export async function askStructured(request: StructuredRequest): Promise<Record<string, unknown>> {
    const checked = structuredRequestSchema.safeParse(request);
    // The reason would quote the request.
    if (!checked.success) throw new Error('INVALID_STRUCTURED_REQUEST');
    const { provider = DEFAULT_PROVIDER, signal, ...question } = checked.data;
    const model = await models[provider]();
    return model.ask(question, signal);
}
