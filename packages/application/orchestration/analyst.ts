import {
    analysisSchema,
    type ActionSpec,
    type Analysis,
    type Lease,
    type UIState,
} from '@ade/contracts';
import type { AnalysisInput } from '@ade/ports';
import type { RunJournal } from './journal.js';

const MAX_CANDIDATES = 50;
interface Context {
    // What the last step changed, in the words of the page.
    readonly change: string;
    readonly goal?: string | undefined;
    readonly lease?: Lease | undefined;
}
type Candidate = AnalysisInput['candidates'][number];
function describe({ id, name, role, context, kind }: ActionSpec): Candidate {
    return { id, name, role, context, kind };
}
function references(result: Analysis): readonly string[] {
    return [
        ...result.nextActionIds,
        ...result.proposals.map((p) => p.candidateId),
        ...result.scenarios.flatMap((s) => s.actionIds),
        ...result.domain.map((d) => d.candidateId),
        ...(result.interpretation?.followUpIds ?? []),
    ];
}

/** Asks the model about new screens. The answer may only refer to controls it was shown. */
export class Analyst {
    readonly #running = new Set<string>();
    #available: boolean;
    constructor(private readonly journal: RunJournal) {
        const { record } = journal;
        this.#available = record.plan.scope.ai;
        if (!this.#available) record.warn('ai-disabled');
    }
    async analyze(state: UIState, context: Context): Promise<Analysis | null> {
        const actions = state.observation.actions.filter((a) => !a.sensitive && !a.ambiguous);
        const { signal } = this.journal.runtime;
        if (!this.#available || actions.length === 0 || signal.aborted) return null;
        if (this.#running.has(state.id) || !this.#reserve()) return null;
        this.#running.add(state.id);
        try {
            const input = this.#input(state, actions, context);
            return await this.journal.keep(context.lease, () => this.#propose(input));
        } finally {
            this.#running.delete(state.id);
        }
    }
    #input(state: UIState, actions: readonly ActionSpec[], context: Context): AnalysisInput {
        const { change, goal } = context;
        const known = this.journal.record.map.snapshot().features;
        return {
            serviceId: this.journal.ref.serviceId,
            stateId: state.id,
            candidates: actions.slice(0, MAX_CANDIDATES).map((action) => describe(action)),
            knownFeatures: known
                .slice(-50)
                .map((f) => ({ id: f.id, name: f.name, context: f.context })),
            changes: change ? [change] : [],
            ...(goal === undefined ? {} : { goal }),
        };
    }
    #reserve(): boolean {
        const { record, runtime, ref, now } = this.journal;
        if (!record.run.reserve('ai', now, true)) {
            record.warn('ai-limit');
            return false;
        }
        runtime.store.countAi(ref, record.run.snapshot().aiCalls, runtime.fence);
        return true;
    }
    async #propose(input: AnalysisInput): Promise<Analysis | null> {
        const { runtime, record, now } = this.journal;
        const { signal, model } = runtime;
        try {
            const remaining = record.run.snapshot().limits.maxDurationMs - record.run.activeMs(now);
            const deadline = AbortSignal.timeout(Math.max(1, remaining));
            const answer = await model.propose(input, AbortSignal.any([signal, deadline]));
            const result = analysisSchema.parse(answer);
            const shown = new Set(input.candidates.map((a) => a.id));
            if (references(result).some((id) => !shown.has(id)))
                throw new Error('Unknown candidate');
            return result;
        } catch {
            this.#available = false;
            record.warn('ai-unavailable-or-invalid');
            return null;
        }
    }
}
