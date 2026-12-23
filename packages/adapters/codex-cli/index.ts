import type { Analysis } from '@ade/contracts';
import type { AnalysisInput, ModelProviderPort } from '@ade/ports';
import { prompt, parse } from './messages.js';
import { runCodex } from './process.js';
import { wireSchema } from './schema.js';

export { CodexQaAdvisor } from './qa-advisor.js';

export class CodexCliAdapter implements ModelProviderPort {
    constructor(private readonly timeoutMs = 45_000) {}

    async propose(input: AnalysisInput, signal?: AbortSignal): Promise<Analysis> {
        const { timeoutMs } = this;
        const call = { input: prompt(input), schema: wireSchema(), effort: 'low' } as const;
        return parse(await runCodex({ ...call, timeoutMs }, signal));
    }
}
