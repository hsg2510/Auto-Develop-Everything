import { analysisSchema, type Analysis, type Proposal } from '@ade/contracts';
import type { AnalysisInput, ModelProviderPort } from '@ade/ports';
import { permitted, redact } from './privacy.js';

function distinctSubset(ids: readonly string[], allowed: ReadonlySet<string>): boolean {
    return new Set(ids).size === ids.length && ids.every((id) => allowed.has(id));
}
function safeClaim(p: Proposal, known: ReadonlySet<string>): boolean {
    return (
        (p.mergeWith === null || known.has(p.mergeWith)) &&
        permitted(p.name, 100) &&
        permitted(p.category, 60) &&
        permitted(p.expectedEffect, 240)
    );
}

export class ValidatedModelProvider implements ModelProviderPort {
    constructor(private readonly inner: ModelProviderPort) {}
    async propose(input: AnalysisInput, signal?: AbortSignal): Promise<Analysis> {
        const safe = redact(input);
        const candidates = new Set(safe.candidates.map((c) => c.id));
        const known = new Set(safe.knownFeatures.map((f) => f.id));
        if (candidates.size !== safe.candidates.length || known.size !== safe.knownFeatures.length)
            throw new Error('AMBIGUOUS_MODEL_INPUT');
        if (candidates.size === 0) return { proposals: [], nextActionIds: [] };
        const result = analysisSchema.safeParse(await this.inner.propose(safe, signal));
        if (!result.success) throw new Error('INVALID_PROPOSAL');
        const { proposals, nextActionIds } = result.data;
        if (
            !distinctSubset(nextActionIds, candidates) ||
            !distinctSubset(
                proposals.map((p) => p.candidateId),
                candidates
            ) ||
            !proposals.every((p) => safeClaim(p, known))
        )
            throw new Error('UNTRUSTED_PROPOSAL');
        return result.data;
    }
}

export class TimedModelDecorator implements ModelProviderPort {
    constructor(
        private readonly inner: ModelProviderPort,
        private readonly now: () => number,
        private readonly record: (ms: number) => void
    ) {}
    async propose(input: AnalysisInput, signal?: AbortSignal): Promise<Analysis> {
        const start = this.now();
        try {
            return await this.inner.propose(input, signal);
        } finally {
            // Metric failures must not turn a valid proposal into a model failure.
            try {
                this.record(this.now() - start);
            } catch {
                // Measurement is best-effort.
            }
        }
    }
}
