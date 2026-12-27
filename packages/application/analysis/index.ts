import { analysisSchema, type Analysis, type AnalysisDraft, type Proposal } from '@ade/contracts';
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
function safeScenarios({ scenarios }: Analysis, candidates: ReadonlySet<string>): boolean {
    return scenarios.every(
        ({ goal, actionIds }) =>
            actionIds.length > 0 && distinctSubset(actionIds, candidates) && permitted(goal, 200)
    );
}
function safeDomain({ domain }: Analysis, candidates: ReadonlySet<string>): boolean {
    return domain.every(
        ({ candidateId, entity, rule }) =>
            candidates.has(candidateId) && permitted(entity, 60) && permitted(rule, 240)
    );
}
function safeInterpretation(
    { interpretation }: Analysis,
    candidates: ReadonlySet<string>
): boolean {
    return (
        interpretation === null ||
        (distinctSubset(interpretation.followUpIds, candidates) &&
            permitted(interpretation.summary, 240))
    );
}

export class ValidatedModelProvider implements ModelProviderPort {
    constructor(private readonly inner: ModelProviderPort) {}
    async ready(): Promise<void> {
        await this.inner.ready?.();
    }
    async propose(input: AnalysisInput, signal?: AbortSignal): Promise<Analysis> {
        const safe = redact(input);
        const candidates = new Set(safe.candidates.map((c) => c.id));
        const known = new Set(safe.knownFeatures.map((f) => f.id));
        const behind = safe.destinations.flatMap((d) => d.candidates.map((c) => c.id));
        if (candidates.size !== safe.candidates.length || known.size !== safe.knownFeatures.length)
            throw new Error('AMBIGUOUS_MODEL_INPUT');
        if (candidates.size === 0)
            return analysisSchema.parse({ proposals: [], nextActionIds: [] });
        const result = analysisSchema.safeParse(await this.inner.propose(safe, signal));
        if (!result.success) throw new Error('INVALID_PROPOSAL');
        const { proposals, nextActionIds } = result.data;
        const claimed = proposals.map((p) => p.candidateId);
        if (
            !distinctSubset(nextActionIds, candidates) ||
            !distinctSubset(claimed, candidates) ||
            !proposals.every((p) => safeClaim(p, known)) ||
            !safeScenarios(result.data, new Set([...candidates, ...behind])) ||
            !safeDomain(result.data, candidates) ||
            !safeInterpretation(result.data, candidates)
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
    async ready(): Promise<void> {
        await this.inner.ready?.();
    }
    async propose(input: AnalysisInput, signal?: AbortSignal): Promise<AnalysisDraft> {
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
