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
const MAX_DESTINATIONS = 5;
const MAX_BEHIND = 8;
// Node.js treats a longer delay as one millisecond.
const LONGEST_TIMER = 2 ** 31 - 1;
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
/** A model that sees no picture cannot say anything about a drawn shape. */
function harmless(action: ActionSpec): boolean {
    return !action.sensitive && !action.ambiguous && action.visual === undefined;
}
function references(result: Analysis): readonly string[] {
    return [
        ...result.nextActionIds,
        ...result.proposals.map((p) => p.candidateId),
        ...result.domain.map((d) => d.candidateId),
        ...(result.interpretation?.followUpIds ?? []),
    ];
}
/** Only a scenario may go on to a screen behind one of the shown links. */
function known(result: Analysis, { candidates, destinations }: AnalysisInput): boolean {
    const shown = new Set(candidates.map(({ id }) => id));
    const behind = new Set(destinations.flatMap((d) => d.candidates.map(({ id }) => id)));
    return (
        references(result).every((id) => shown.has(id)) &&
        result.scenarios.every((s) => s.actionIds.every((id) => shown.has(id) || behind.has(id)))
    );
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
        const actions = state.observation.actions.filter((a) => harmless(a));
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
        const { features } = this.journal.record.map.snapshot();
        const candidates = actions.slice(0, MAX_CANDIDATES);
        return {
            serviceId: this.journal.ref.serviceId,
            stateId: state.id,
            candidates: candidates.map((action) => describe(action)),
            destinations: this.#destinations(state, candidates),
            knownFeatures: features
                .slice(-50)
                .map((f) => ({ id: f.id, name: f.name, context: f.context })),
            changes: change ? [change] : [],
            ...(goal === undefined ? {} : { goal }),
        };
    }
    /** What earlier visits found behind the links, without the controls that both pages share. */
    #destinations(state: UIState, shown: readonly ActionSpec[]): AnalysisInput['destinations'] {
        const { record } = this.journal;
        // The same link may lead somebody else to another screen.
        const targets = new Map(
            record
                .transitions()
                .filter(({ to }) => record.states.get(to)?.role === state.role)
                .map(({ actionId, to }) => [actionId, to])
        );
        const own = new Set(state.observation.actions.map(({ id }) => id));
        return shown
            .filter(({ href }) => href !== undefined)
            .flatMap(({ id: via }) => {
                const page = record.states.get(targets.get(via) ?? '');
                if (!page) return [];
                const behind = page.observation.actions.filter(
                    (a) => harmless(a) && !own.has(a.id)
                );
                const candidates = behind.slice(0, MAX_BEHIND).map((action) => describe(action));
                return candidates.length === 0 ? [] : [{ via, candidates }];
            })
            .slice(0, MAX_DESTINATIONS);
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
            const deadline = AbortSignal.timeout(Math.min(Math.max(1, remaining), LONGEST_TIMER));
            const answer = await model.propose(input, AbortSignal.any([signal, deadline]));
            const result = analysisSchema.parse(answer);
            if (!known(result, input)) throw new Error('Unknown candidate');
            return result;
        } catch {
            this.#available = false;
            record.warn('ai-unavailable-or-invalid');
            return null;
        }
    }
}
