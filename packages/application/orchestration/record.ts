import {
    autonomySchema,
    evidenceSchema,
    attemptSchema,
    id,
    runSchema,
    scopeSchema,
    stateSchema,
    stepSchema,
    text,
    transitionSchema,
    type Attempt,
    type Evidence,
    type Formats,
    type InterventionRecord,
    type LedgerChange,
    type LedgerEntry,
    type LoginPlan,
    type PlanRecord,
    type ReportView,
    type Scope,
    type SourceCatalog,
    type Step,
    type Transition,
    type UIState,
    type Usage,
} from '@ade/contracts';
import { ExecutionPolicy, ExplorationRun } from '@ade/exploration';
import { FeatureMap, Revisit, outcomeOf, type Baseline } from '@ade/knowledge';
import { boundaryInputs, conditions, drawnFindings, scenarios, supplierFor } from '@ade/scenarios';
import { z } from 'zod';
import { AutonomyBook, concernsAutonomy, type AutonomyChange } from './autonomy.js';
import { TaskScheduler, isMutation, type Task } from './scheduler.js';
import { WriteLog } from './write-log.js';
import { FINGERPRINT_VERSION, StateIndex, difference } from './state.js';

// Finding a record again, removing it with a confirmation and checking that it is gone.
const CLEANUP_STEPS = 12;

export type Plan = Pick<
    ReportView,
    'scope' | 'serviceId' | 'runId' | 'url' | 'profile' | 'strategy'
> &
    Readonly<{
        mode: 'autonomous' | 'interactive';
        login: LoginPlan | null;
        cleanup: boolean;
        baseline: Baseline | null;
        // What the approved project says. It only suggests work and never counts as an observation.
        source: SourceCatalog | null;
    }>;
export const formats: Formats = {
    policy: 2,
    strategy: 2,
    fingerprint: FINGERPRINT_VERSION,
    ledger: 1,
};

const ideaSchema = z
    .strictObject({ stateId: id, goal: text, actionIds: z.array(id).readonly() })
    .readonly();
export type ScenarioIdea = z.infer<typeof ideaSchema>;
const mementoSchema = z.strictObject({
    run: runSchema,
    scope: scopeSchema,
    states: z.array(stateSchema),
    attempts: z.array(attemptSchema),
    transitions: z.array(transitionSchema),
    evidence: z.array(evidenceSchema),
    diagnostics: z.array(z.string()),
    paths: z.array(z.tuple([id, z.array(stepSchema).readonly()])),
    ideas: z.array(ideaSchema),
    // Validated by the owners of those formats.
    scheduler: z.unknown(),
    map: z.unknown(),
    autonomy: autonomySchema.unwrap().omit({
        status: true,
        mode: true,
        login: true,
        cleanup: true,
        baseline: true,
        unresolvedWrites: true,
    }),
});
type Change<T extends LedgerChange['type']> = Extract<LedgerChange, { type: T }>;
type Observed = Change<'observed'>;

// A creation counts as doubtful until its record has been located.
function doubtful({ status, effect, marker }: Attempt): boolean {
    if (!isMutation(effect)) return false;
    return (
        status === 'Unknown' ||
        (status === 'Observed' && effect === 'create' && marker !== undefined)
    );
}

/**
 * State of one exploration, changed only by applying ledger changes. Live commits and
 * crash recovery run the same code, so a replay reaches the same graph and queue.
 */
export class RunRecord {
    readonly states: StateIndex;
    readonly scheduler: TaskScheduler;
    readonly writes: WriteLog;
    #map: FeatureMap;
    #autonomy = new AutonomyBook();
    #scope: Scope;
    #policy: ExecutionPolicy;
    readonly #run: ExplorationRun;
    readonly #attempts = new Map<string, Attempt>();
    readonly #transitions: Transition[] = [];
    readonly #evidence = new Map<string, Evidence>();
    readonly #diagnostics = new Set<string>();
    // Shortest known way to each state that changes nothing on the service.
    readonly #paths = new Map<string, readonly Step[]>();
    readonly #ideas: ScenarioIdea[] = [];
    // Derived from states and transitions, never saved.
    #proven = 0;
    // Present in an incremental run only. Derived from states and transitions, never saved.
    readonly #revisit: Revisit | undefined;

    constructor(
        readonly plan: Plan,
        run: ExplorationRun
    ) {
        this.#run = run;
        this.#scope = plan.scope;
        this.#policy = this.#judge();
        this.states = new StateIndex(plan.scope);
        this.writes = new WriteLog(plan.runId);
        this.#revisit = plan.baseline ? new Revisit(plan.baseline, plan.runId) : undefined;
        this.#map = new FeatureMap(plan.scope);
        this.scheduler = new TaskScheduler(
            this.#policy,
            plan.strategy,
            run.snapshot().limits.maxDepth,
            plan.scope.role
        );
    }
    get run(): ExplorationRun {
        return this.#run;
    }
    get map(): FeatureMap {
        return this.#map;
    }
    get autonomy(): AutonomyBook {
        return this.#autonomy;
    }
    get policy(): ExecutionPolicy {
        return this.#policy;
    }
    get scope(): Scope {
        return this.#scope;
    }
    #judge(): ExecutionPolicy {
        return new ExecutionPolicy(this.#scope, this.#autonomy.resources, {
            writes: (id) => this.writes.asked(id),
            // The same button may stand next to another article, which nobody was asked about.
            consented: (id, observation) => {
                const place = this.#autonomy.interventions.agreed(id);
                if (place === undefined) return false;
                return this.states.identify(observation, place.role) === place.stateId;
            },
        });
    }
    warn(message: string): void {
        this.#diagnostics.add(message);
    }
    warned(message: string): boolean {
        return this.#diagnostics.has(message);
    }
    warnings(): readonly string[] {
        return [...this.#diagnostics];
    }
    attempts(): readonly Attempt[] {
        return [...this.#attempts.values()];
    }
    transitions(): readonly Transition[] {
        return [...this.#transitions];
    }
    attempt(id: string): Attempt | undefined {
        return this.#attempts.get(id);
    }
    evidenceOf(ids: readonly string[]): readonly Evidence[] {
        return ids.map((id) => {
            const item = this.#evidence.get(id);
            if (!item) throw new Error('Evidence missing');
            return item;
        });
    }
    pathTo(stateId: string): readonly Step[] | undefined {
        return this.#paths.get(stateId);
    }
    ideas(): readonly ScenarioIdea[] {
        return [...this.#ideas];
    }
    /**
     * Part of the budget that exploration leaves for finding, removing and checking its records,
     * and that many more that nobody has found yet.
     */
    cleanupReserve(more = 0): number {
        if (!this.plan.cleanup) return 0;
        return (this.#autonomy.resources.cleanupOrder().length + more) * CLEANUP_STEPS;
    }
    /** Whether the control was tried before, anywhere or on the given screen. */
    explored(actionId: string, from?: string): boolean {
        return this.attempts().some(
            (a) =>
                a.actionId === actionId &&
                a.kind === 'explore' &&
                a.status === 'Observed' &&
                (from === undefined || a.from === from)
        );
    }
    /** Writes stay blocked while an earlier effect is unknown and nobody has settled the question. */
    frozen(): boolean {
        const open = this.#autonomy.interventions.open();
        if (open.some((r) => r.kind === 'UncertainWrite')) return true;
        const asked = new Set(
            this.#autonomy.interventions
                .snapshot()
                .flatMap(({ condition: c }) => (c.type === 'marker' ? [c.attemptId] : []))
        );
        return this.attempts().some(
            (a) =>
                a.status === 'Unknown' &&
                a.kind !== 'cleanup' &&
                isMutation(a.effect) &&
                !asked.has(a.id) &&
                !this.#explained().has(a.id)
        );
    }
    // Changes linked to a record, to its removal, or confirmed through a request.
    #explained(): ReadonlySet<string> {
        const { resources, interventions } = this.#autonomy;
        const owned = new Set(resources.snapshot().map((r) => r.attemptId));
        for (const { cleanup } of resources.snapshot())
            if (cleanup.status === 'Cleaned') for (const id of cleanup.attemptIds) owned.add(id);
        for (const { condition, status: state } of interventions.snapshot())
            if (condition.type === 'marker' && state === 'Resolved') owned.add(condition.attemptId);
        return owned;
    }
    /** Changes that may have left something behind which nobody has located. */
    unresolved(): readonly string[] {
        const explained = this.#explained();
        return this.attempts()
            .filter((a) => doubtful(a) && !explained.has(a.id))
            .map(({ id: attemptId }) => attemptId);
    }

    apply(change: LedgerChange, at: number): void {
        if (concernsAutonomy(change)) {
            this.#autonomy.apply(change, at);
            this.#follow(change);
            return;
        }
        switch (change.type) {
            case 'started': {
                return;
            }
            case 'sourced': {
                this.#evidence.set(change.evidence.id, change.evidence);
                return;
            }
            case 'observed':
            case 'failed':
            case 'settled':
            case 'held': {
                this.#advance(change);
                return;
            }
            case 'paused':
            case 'waiting':
            case 'resumed':
            case 'finished': {
                this.#lifecycle(change, at);
            }
        }
    }
    #advance(change: Change<'observed' | 'failed' | 'settled' | 'held'>): void {
        if (change.type === 'held') {
            for (const entry of change.entries) this.scheduler.hold(entry);
            return;
        }
        if (change.type === 'observed') this.#observe(change);
        if (change.type === 'failed') {
            this.#finishAttempt(change.attempt);
            this.#run.progress(0);
        }
        if (change.settles) this.#settle(change.settles);
        if (change.type === 'failed' && change.attempt.reason === 'write-needed')
            this.#reconsider();
    }
    // Some records change what may run next.
    #follow(change: AutonomyChange): void {
        if (change.type === 'policy') this.#amend(change);
        if (change.type === 'resource') this.#reconsider();
        if (change.type === 'plan') this.#schedule(change.record);
        if (change.type === 'plan' && change.record.status === 'Completed') this.#deduce();
        if (change.type === 'intervention') this.#unblock(change.record);
        if (change.type !== 'plan') this.#postpone();
    }
    /** A proven condition is a discovery too, although it adds no feature. */
    #deduce(): void {
        if (this.#run.status === 'Finished') return;
        const proven = this.#provenConditions();
        if (proven > this.#proven) this.#run.progress(proven - this.#proven);
        this.#proven = proven;
    }
    #provenConditions(): number {
        if (this.plan.profile === 'quick') return 0;
        const { role } = this.plan.scope;
        const rules = conditions(this.states.all(), this.#transitions, role);
        return rules.filter(({ status }) => status === 'Supported').length;
    }
    #settle({ taskKey, outcome, reason }: NonNullable<Observed['settles']>): void {
        this.scheduler.settle(taskKey, outcome, reason);
    }
    #schedule(plan: PlanRecord): void {
        const stateId = plan.steps[0]?.stateId ?? null;
        const path = stateId === null ? undefined : this.#paths.get(stateId);
        if (plan.status === 'Planned' && path) this.scheduler.offerPlan(plan, path);
    }
    // An uncertain write is never queued again. Its answer only lifts the freeze for others.
    #unblock({ status, condition, affected }: InterventionRecord): void {
        if (status === 'Resolved' && condition.type !== 'marker') this.scheduler.release(affected);
        // From now on the control counts as a change, which other workers have to respect.
        if (condition.type === 'payment') this.#reconsider();
        if (!this.frozen()) this.scheduler.release(this.scheduler.heldFor('write-frozen'));
    }
    #lifecycle(change: Change<'paused' | 'waiting' | 'resumed' | 'finished'>, at: number): void {
        switch (change.type) {
            case 'paused': {
                this.#run.pause(at);
                return;
            }
            case 'waiting': {
                this.#run.wait(at);
                return;
            }
            case 'resumed': {
                this.#run.resume(at);
                return;
            }
            case 'finished': {
                this.#run.finish(change.reason, at);
            }
        }
    }
    #amend({ effect, change }: Change<'policy'>): void {
        const allow = this.#scope.allow.filter((item) => item !== effect);
        this.#scope = { ...this.#scope, allow: change === 'grant' ? [...allow, effect] : allow };
        this.#reconsider();
    }
    // Proven ownership and changed permissions both alter which parked tasks may run.
    #reconsider(): void {
        this.#policy = this.#judge();
        this.scheduler.adopt(this.#policy, (id) => this.states.get(id));
    }
    #finishAttempt(attempt: Attempt): void {
        if (this.#attempts.has(attempt.id)) throw new Error('Attempt is already settled');
        this.#attempts.set(attempt.id, attempt);
        if (attempt.status === 'Rejected') this.writes.withdraw(attempt);
        else this.writes.intend(attempt);
    }
    #observe(change: Observed): void {
        const { attempt, observation, path, role } = change;
        for (const item of change.evidence) this.#evidence.set(item.id, item);
        const fresh = this.states.get(this.states.identify(observation, role)) === undefined;
        const before = this.#before(change);
        const state = this.states.capture(
            observation,
            path.map((s) => s.actionId),
            change.evidence.map((e) => e.id),
            role
        );
        if (attempt) this.#finishAttempt(attempt);
        this.states.dress(state.id, change);
        this.#remember(state.id, path);
        const known = this.#knowledge();
        this.#learn(change, state, fresh, before);
        if (attempt) this.#run.progress(this.#knowledge() - known);
    }
    /** A known feature that another role can use as well is also a discovery. */
    #knowledge(): number {
        const { features } = this.#map.snapshot();
        return features.reduce((sum, { roles }) => sum + (roles?.length ?? 1), 0);
    }
    #learn(change: Observed, state: UIState, fresh: boolean, before: UIState | undefined): void {
        const { attempt, analysis, path, role } = change;
        const refs = this.evidenceOf([...change.beforeEvidenceIds, ...state.evidenceIds]);
        if (fresh) {
            this.#map.discover(state, refs, analysis?.proposals ?? []);
            this.#visit(state);
            this.#sample(state, path, role);
        }
        this.#suggest(state.id, analysis);
        if (attempt && before) this.#transition(attempt, before, state, refs);
        // A deliberately invalid input proves a constraint. Its screen is not a new starting point.
        if ((attempt?.input?.partition ?? 'valid') === 'valid')
            this.scheduler.offer(state, path, analysis?.nextActionIds ?? [], before);
        if (attempt) this.#retire(attempt);
        this.#postpone();
    }
    /** Leaves confirmed features of the baseline for later, judged by what is known by now. */
    #postpone(): void {
        if (!this.#revisit) return;
        const needed = this.#suppliers();
        this.scheduler.review((task) => {
            const featureId = this.#map.featureId(task.stateId, task.actionId);
            return !needed.has(featureId) && this.#postponed(task);
        });
    }
    /** Whether every step of a plan would only repeat what the baseline has confirmed. */
    repeats({ role, steps }: Pick<PlanRecord, 'role' | 'steps'>): boolean {
        if (!this.#revisit) return false;
        const states = this.states.all();
        return steps.every(({ stateId, actionId }) => {
            const offered = states.find((s) => this.#map.featureId(s.id, actionId) !== null);
            const screen = stateId ?? offered?.id;
            return screen !== undefined && this.#postponed({ stateId: screen, actionId, role });
        });
    }
    #postponed({ stateId, actionId, role }: Pick<Task, 'stateId' | 'actionId' | 'role'>): boolean {
        const state = this.states.get(stateId);
        const featureId = this.#map.featureId(stateId, actionId);
        const action = state?.observation.actions.find(({ id }) => id === actionId);
        if (!this.#revisit || !state || !action) return false;
        // Scrolling belongs to no feature. It matters where something new may be out of sight.
        if (featureId === null) return true;
        const { template } = state;
        return this.#revisit.postpones({ featureId, role, template, context: action.context });
    }
    /** Features that create the data which a new feature still waits for. */
    #suppliers(): ReadonlySet<string | null> {
        const states = this.states.all();
        const waiting = this.#autonomy.requirements.open().filter(({ stateId, actionId, role }) => {
            return actionId !== null && !this.#postponed({ stateId, actionId, role });
        });
        return new Set(
            waiting.flatMap((item) => {
                const from = supplierFor(item, states);
                return from ? [this.#map.featureId(from.stateId, from.actionId)] : [];
            })
        );
    }
    #retire({ kind, from, actionId, input }: Attempt): void {
        if (kind === 'cleanup') this.scheduler.dismiss(actionId);
        // A scenario may have reached this control before its own task did.
        if (kind === 'explore' && from !== null) this.scheduler.skip(from, { actionId, input });
    }
    #remember(stateId: string, path: readonly Step[]): void {
        if (path.some((step) => isMutation(step.effect))) return;
        const known = this.#paths.get(stateId);
        if (!known || known.length > path.length) this.#paths.set(stateId, path);
    }
    #sample(state: UIState, path: readonly Step[], role: string): void {
        if (this.#scope.policyVersion === 1) return;
        for (const action of state.observation.actions) {
            if (action.kind !== 'fill' || action.filled === true) continue;
            if (this.#policy.evaluate(action, state.observation).kind !== 'Allow') continue;
            const base = { stateId: state.id, actionId: action.id, role, path };
            for (const { input } of boundaryInputs(action)) this.scheduler.offerInputs(base, input);
        }
    }
    #suggest(stateId: string, analysis: Observed['analysis']): void {
        for (const { goal, actionIds } of analysis?.scenarios ?? [])
            if (actionIds.length > 0) this.#ideas.push({ stateId, goal, actionIds });
    }
    #before({ attempt, before, beforeEvidenceIds }: Observed): UIState | undefined {
        const from = attempt?.from ?? null;
        if (from === null || !before) return undefined;
        const known = this.states.get(from);
        if (!known) throw new Error('Unknown source state');
        return { ...known, observation: before, evidenceIds: [...beforeEvidenceIds] };
    }
    #transition(
        attempt: Attempt,
        before: UIState,
        after: UIState,
        refs: readonly Evidence[]
    ): void {
        const edge: Transition = {
            id: 't-' + attempt.id,
            from: before.id,
            to: after.id,
            attemptId: attempt.id,
            actionId: attempt.actionId,
            effect: difference(before.observation, after.observation),
            evidenceIds: [...new Set(refs.map((e) => e.id))],
        };
        this.#transitions.push(edge);
        this.#map.record(attempt, edge, before, after, refs);
        const { actions } = before.observation;
        const used = actions.find((a) => a.id === attempt.actionId);
        if (used?.visual !== undefined) this.#judgeDrawn();
        this.#conclude(attempt, before, after);
    }
    #judgeDrawn(): void {
        const found = drawnFindings(this.states.all(), this.#transitions);
        const confirmed = found.filter(({ status }) => status === 'Confirmed');
        this.#map.confirmDrawn(confirmed.map(({ action }) => action.id));
    }
    #visit(state: UIState): void {
        const { actions } = state.observation;
        const controls = actions.flatMap(({ id, context, constraints = [] }) => {
            const featureId = this.#map.featureId(state.id, id);
            return featureId === null ? [] : [{ featureId, context, constraints }];
        });
        this.#revisit?.visit(state, state.role ?? this.plan.scope.role, controls);
    }
    #conclude({ featureId, actionId, input }: Attempt, from: UIState, to: UIState): void {
        if (featureId === null || (input?.partition ?? 'valid') !== 'valid') return;
        const role = from.role ?? this.plan.scope.role;
        const outcome = outcomeOf({ featureId, actionId, role, from, to });
        this.#revisit?.conclude(outcome, from.template);
    }

    replay(entry: LedgerEntry): void {
        for (const change of entry.changes) this.apply(change, entry.at);
        for (const message of entry.warnings) this.warn(message);
        this.#run.tick(entry.at);
        this.#run.recover(entry.usage);
        // Only the sequence matters here, so any kind that is valid in every open status will do.
        const kind = this.#run.status === 'Finished' ? 'RunFinished' : 'RecoveryRecorded';
        if (this.#run.event(kind).seq !== entry.seq) throw new Error('Ledger is out of order');
    }
    usage(): Usage {
        return this.#run.usage();
    }
    #incomplete(): boolean {
        // A direct visit that showed another screen was followed by the full way.
        return this.attempts().some(
            ({ status, reason }) => status !== 'Observed' && reason !== 'shortcut-mismatch'
        );
    }
    view(now: number): ReportView {
        const run = this.#run.snapshot();
        const states = this.states.all();
        const pending = this.scheduler.outstanding();
        const { mode, login, cleanup, baseline, source: _source, ...plan } = this.plan;
        const settings = { mode, login, cleanup, ...(baseline && { baseline: baseline.ref }) };
        return {
            ...plan,
            ...this.#map.snapshot(),
            scope: this.#scope,
            schemaVersion: 2,
            revision: run.seq,
            run,
            states,
            pending,
            scenarios: scenarios(states, this.#transitions),
            diagnostics: [...this.#diagnostics],
            durationMs: now - run.startedAt,
            partial: pending.length > 0 || run.stopReason !== 'Exhausted' || this.#incomplete(),
            evidence: [...this.#evidence.values()],
            attempts: this.attempts(),
            transitions: [...this.#transitions],
            autonomy: {
                ...this.#autonomy.snapshot(),
                ...settings,
                unresolvedWrites: this.unresolved(),
                status: this.#run.status,
            },
        };
    }

    memento(): string {
        return JSON.stringify({
            run: this.#run.snapshot(),
            scope: this.#scope,
            states: this.states.all(),
            attempts: this.attempts(),
            transitions: this.#transitions,
            evidence: [...this.#evidence.values()],
            diagnostics: [...this.#diagnostics],
            paths: [...this.#paths],
            ideas: this.#ideas,
            scheduler: this.scheduler.memento(),
            map: this.#map.memento(),
            autonomy: this.#autonomy.snapshot(),
        });
    }
    /** Rebuilds what decides about known features. The order of the entries does not matter. */
    #recall(): void {
        if (!this.#revisit) return;
        for (const state of this.states.all()) this.#visit(state);
        for (const { attemptId, from, to } of this.#transitions) {
            const attempt = this.#attempts.get(attemptId);
            const before = this.states.get(from);
            const after = this.states.get(to);
            if (attempt && before && after) this.#conclude(attempt, before, after);
        }
    }
    static restore(plan: Plan, payload: string): RunRecord {
        const saved = mementoSchema.parse(JSON.parse(payload));
        const identity = {
            runId: plan.runId,
            serviceId: plan.serviceId,
            limits: saved.run.limits,
        };
        const record = new RunRecord(plan, ExplorationRun.restore(saved.run, identity));
        if (saved.scope.serviceId !== plan.serviceId || saved.scope.origin !== plan.scope.origin)
            throw new Error('Checkpoint belongs to a different scope');
        record.#scope = saved.scope;
        record.states.restore(saved.states);
        record.scheduler.restore(saved.scheduler);
        record.#map = FeatureMap.restore(plan.scope, saved.map);
        record.#autonomy = AutonomyBook.restore(saved.autonomy);
        for (const item of saved.attempts) record.#finishAttempt(item);
        record.#transitions.push(...saved.transitions);
        // A feature that an attempt refers to was confirmed at that time.
        const named = saved.attempts.filter(({ featureId }) => featureId !== null);
        record.#map.confirmDrawn(named.map(({ actionId }) => actionId));
        record.#judgeDrawn();
        record.#proven = record.#provenConditions();
        for (const item of saved.evidence) record.#evidence.set(item.id, item);
        for (const message of saved.diagnostics) record.warn(message);
        for (const [stateId, path] of saved.paths) record.#paths.set(stateId, path);
        record.#ideas.push(...saved.ideas);
        record.#policy = record.#judge();
        // The saved queue already reflects this policy and every request resolved since.
        record.scheduler.follow(record.#policy);
        record.#recall();
        return record;
    }
}
