import type { Analysis } from '@ade/contracts';
import type { AnalysisInput, ModelProviderPort } from '@ade/ports';
import { prompt, parse } from './messages.js';
import { runCodex } from './process.js';

export class CodexCliAdapter implements ModelProviderPort {
    constructor(private readonly timeoutMs = 45_000) {}

    async propose(input: AnalysisInput, signal?: AbortSignal): Promise<Analysis> {
        const output = await runCodex(prompt(input), this.timeoutMs, signal);
        return parse(output);
    }
}
