import type {
    ReportView,
    RunEvent,
    Attempt,
    Transition,
    Evidence,
    Observation,
    UIState,
    StopReason,
    Analysis,
} from '@ade/contracts';
import { analysisSchema } from '@ade/contracts';
import { ExplorationRun, ExecutionPolicy } from '@ade/exploration';
import { FeatureMap } from '@ade/knowledge';
import { scenarios } from '@ade/scenarios';
import type {
    ArtifactStore,
    BrowserPort,
    Clock,
    ModelProviderPort,
    RunObserver,
    RunStore,
} from '@ade/ports';
import { StateIndex, difference } from './state.js';
import { TaskScheduler, type Step } from './scheduler.js';

export type Plan = Pick<
    ReportView,
    'scope' | 'serviceId' | 'runId' | 'url' | 'profile' | 'strategy'
>;
export interface Runtime {
    readonly clock: Clock;
    readonly run: ExplorationRun;
    readonly browser: BrowserPort;
    readonly store: RunStore;
    readonly files: ArtifactStore;
    readonly model: ModelProviderPort;
    readonly observers: readonly RunObserver[];
    readonly signal: AbortSignal;
}

export class RunJournal {
    readonly states: StateIndex;
    readonly scheduler: TaskScheduler;
    readonly policy: ExecutionPolicy;
    readonly map: FeatureMap;
    readonly #attempts: Attempt[] = [];
    readonly #transitions: Transition[] = [];
    readonly #evidence = new Map<string, Evidence>();
    readonly #diagnostics = new Set<string>();
    #aiAvailable: boolean;
    constructor(
        readonly plan: Plan,
        readonly runtime: Runtime
    ) {
        this.policy = new ExecutionPolicy(plan.scope);
        this.states = new StateIndex(plan.scope);
        this.scheduler = new TaskScheduler(
            this.policy,
            plan.strategy,
            runtime.run.snapshot().limits.maxDepth
        );
        this.map = new FeatureMap(plan.scope);
        this.#aiAvailable = plan.scope.ai;
        if (!this.#aiAvailable) this.warn('ai-disabled');
    }
    warn(message: string): void {
        this.#diagnostics.add(message);
    }
    stop(claimed = false): StopReason | null {
        const { clock, run, signal } = this.runtime;
        return signal.aborted
            ? 'Cancelled'
            : run.limit(clock.now(), claimed || this.scheduler.hasFreshWork());
    }
    reserve(attempt: Attempt): boolean {
        const { run, store, clock } = this.runtime;
        if (this.stop(true) !== null || !run.reserve('action', clock.now(), true)) return false;
        store.reserve(this.plan.serviceId, this.plan.runId, run.snapshot().seq, attempt);
        return true;
    }
    async failed(attempt: Attempt, status: 'Rejected' | 'Unknown', reason: string): Promise<void> {
        this.#attempts.push({ ...attempt, status, reason });
        this.runtime.run.progress(0);
        await this.commit('AttemptFinished');
    }
    async observed(
        attempt: Attempt,
        before: UIState | undefined,
        o: Observation,
        path: readonly Step[]
    ): Promise<UIState> {
        const fresh = this.states.get(this.states.identify(o)) === undefined;
        const refs = await this.capture(o, fresh);
        const state = this.states.capture(
            o,
            path.map((s) => s.actionId),
            refs
        );
        const finished: Attempt = { ...attempt, status: 'Observed', evidenceIds: refs };
        this.#attempts.push(finished);
        const prior = this.map.snapshot().features;
        const effect = before ? difference(before.observation, o) : '';
        const ai = fresh ? await this.analyze(state, effect, prior) : undefined;
        const all = this.evidenceFor([...(before?.evidenceIds ?? []), ...refs]);
        if (fresh) this.map.discover(state, all, ai?.proposals ?? []);
        if (before) this.transition(finished, before, state, all, effect);
        this.scheduler.offer(state, path, ai?.nextActionIds ?? [], before);
        this.runtime.run.progress(Math.max(0, this.map.snapshot().features.length - prior.length));
        await this.commit('ObservationRecorded');
        return state;
    }
    // A late UI change is an independent observation. Do not invent an action or a transition.
    async replan(o: Observation, path: readonly Step[]): Promise<UIState> {
        const fresh = this.states.get(this.states.identify(o)) === undefined;
        const refs = await this.capture(o, fresh);
        const state = this.states.capture(
            o,
            path.map((s) => s.actionId),
            refs
        );
        if (fresh) this.map.discover(state, this.evidenceFor(refs), []);
        this.scheduler.offer(state, path, []);
        this.warn('state-changed');
        await this.commit('ObservationRecorded');
        return state;
    }
    private evidenceFor(ids: readonly string[]): Evidence[] {
        return ids.map((id) => {
            const item = this.#evidence.get(id);
            if (!item) throw new Error('Evidence missing');
            return item;
        });
    }
    private transition(
        attempt: Attempt,
        before: UIState,
        after: UIState,
        refs: readonly Evidence[],
        effect: string
    ): void {
        const edge = {
            id: 't-' + attempt.id,
            from: before.id,
            to: after.id,
            attemptId: attempt.id,
            actionId: attempt.actionId,
            effect,
            evidenceIds: refs.map((e) => e.id),
        };
        this.#transitions.push(edge);
        this.map.record(attempt, edge, before, after, refs);
    }
    private async analyze(
        state: UIState,
        effect: string,
        known: ReportView['features']
    ): Promise<Analysis | undefined> {
        const { run, clock, signal } = this.runtime;
        const available = state.observation.actions.filter((a) => !a.sensitive && !a.ambiguous);
        if (!this.#aiAvailable || available.length === 0 || signal.aborted) return;
        if (!run.reserve('ai', clock.now(), true)) {
            this.warn('ai-limit');
            return;
        }
        const candidates = available
            .slice(0, 50)
            .map(({ id, name, role, context, kind }) => ({ id, name, role, context, kind }));
        const knownFeatures = known.slice(-50).map(({ id, name }) => ({ id, name }));
        const input = {
            serviceId: this.plan.serviceId,
            stateId: state.id,
            candidates,
            knownFeatures,
            changes: effect ? [effect] : [],
        };
        return this.propose(input);
    }
    private async propose(
        input: import('@ade/ports').AnalysisInput
    ): Promise<Analysis | undefined> {
        const { run, clock, signal, model } = this.runtime;
        try {
            const { limits, startedAt } = run.snapshot();
            const deadline = AbortSignal.timeout(
                Math.max(1, limits.maxDurationMs + startedAt - clock.now())
            );
            const result = analysisSchema.parse(
                await model.propose(input, AbortSignal.any([signal, deadline]))
            );
            const ids = new Set(input.candidates.map((a) => a.id));
            if (
                result.nextActionIds.some((id) => !ids.has(id)) ||
                result.proposals.some((p) => !ids.has(p.candidateId))
            )
                throw new Error('Unknown candidate');
            return result;
        } catch {
            this.#aiAvailable = false;
            this.warn('ai-unavailable-or-invalid');
            return;
        }
    }
    private async capture(o: Observation, fresh: boolean): Promise<readonly string[]> {
        const { files, browser, clock } = this.runtime;
        const { serviceId, runId, scope } = this.plan;
        const common = { serviceId, runId, capturedAt: clock.now() };
        const data = new TextEncoder().encode(JSON.stringify(o));
        const snapshot = await files.save({ ...common, kind: 'snapshot', data });
        const evidence = [snapshot];
        if (fresh && scope.screenshots) {
            try {
                const image = await browser.screenshot();
                if (image)
                    evidence.push(await files.save({ ...common, kind: 'screenshot', data: image }));
                else this.warn('screenshot-omitted');
            } catch {
                this.warn('screenshot-unavailable');
            }
        }
        for (const e of evidence) this.#evidence.set(e.id, e);
        return evidence.map((e) => e.id);
    }
    private view(): ReportView {
        const { clock, run } = this.runtime;
        const checkpoint = run.snapshot();
        const states = this.states.all();
        const pending = this.scheduler.pending();
        return {
            ...this.plan,
            ...this.map.snapshot(),
            schemaVersion: 1,
            revision: checkpoint.seq,
            run: checkpoint,
            states,
            pending,
            scenarios: scenarios(states, this.#transitions),
            diagnostics: [...this.#diagnostics],
            durationMs: clock.now() - checkpoint.startedAt,
            partial:
                pending.length > 0 ||
                checkpoint.stopReason !== 'Exhausted' ||
                this.#attempts.some((a) => a.status !== 'Observed'),
            evidence: [...this.#evidence.values()],
            attempts: this.#attempts,
            transitions: this.#transitions,
        };
    }
    async commit(kind: RunEvent['kind']): Promise<void> {
        const { store, run, observers } = this.runtime;
        const event = run.event(kind);
        store.commit(event.seq - 1, this.view(), event);
        const results = await Promise.allSettled(observers.map(async (o) => o.onEvent(event)));
        if (results.some((r) => r.status === 'rejected')) this.warn('observer-failed');
    }
}
