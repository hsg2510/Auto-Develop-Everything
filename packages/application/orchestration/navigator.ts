import { randomUUID } from 'node:crypto';
import {
    observationSchema,
    type ActionSpec,
    type Analysis,
    type Appearance,
    type Attempt,
    type InputChoice,
    type LedgerChange,
    type Lease,
    type Observation,
    type Settlement,
    type Step,
    type UIState,
} from '@ade/contracts';
import { ExplorationAction, Service, type Decision } from '@ade/exploration';
import type { BrowserPort, DispatchResult, MarkerReading } from '@ade/ports';
import type { Analyst } from './analyst.js';
import { CommandExecutor } from './command.js';
import type { RunJournal } from './journal.js';
import { isMutation } from './scheduler.js';
import type { Shortcut, Shortcuts } from './shortcuts.js';
import { difference } from './state.js';

export interface Position {
    readonly state: UIState;
    readonly path: readonly Step[];
    readonly role: string;
}
/** Everything known at the moment a control is about to be used. */
export interface Moment extends Position {
    readonly action: ActionSpec;
    readonly effect: Attempt['effect'];
    readonly kind: Attempt['kind'];
    // The network will refuse every change.
    readonly local?: boolean;
}
export interface Seen {
    readonly state: UIState;
    readonly path: readonly Step[];
    readonly attempt: Attempt;
    readonly analysis: Analysis | null;
}
export interface ActionRules {
    // A reason keeps the control unused. Undefined lets it pass.
    refuse(moment: Moment): string | undefined;
    input(moment: Moment): InputChoice | undefined;
    marker(moment: Moment): string | undefined;
    // Follow-up records that belong to the same commit as the observation.
    examine(seen: Seen): readonly LedgerChange[];
}
export type Outcome =
    | { readonly status: 'done'; readonly attempt: Attempt; readonly after: Position }
    // `settled` tells whether the task already left the queue together with the attempt.
    | { readonly status: 'held'; readonly reason: string; readonly settled: boolean }
    | { readonly status: 'lost'; readonly settled: boolean }
    // The change may have reached the service. Nothing is committed until it has been looked up.
    | {
          readonly status: 'uncertain';
          readonly reason: string;
          readonly attempt: Attempt;
          readonly path: readonly Step[];
      };
export interface How {
    readonly kind: Attempt['kind'];
    readonly input?: InputChoice | undefined;
    readonly lease?: Lease | undefined;
    // Task that leaves the queue together with this attempt.
    readonly settles?: string | undefined;
    readonly goal?: string | undefined;
    // Continue on a changed screen as long as the control is still there.
    readonly tolerant?: boolean | undefined;
    readonly extra?: ((after: UIState, attempt: Attempt) => readonly LedgerChange[]) | undefined;
}
type Settle = Settlement['outcome'];
/** What the browsers of one run have in common. */
export interface Aids {
    readonly rules: ActionRules;
    readonly analyst: Analyst;
    readonly shortcuts: Shortcuts;
}
interface Trip {
    readonly role: string;
    readonly path: readonly Step[];
    readonly lease: Lease | undefined;
    readonly purpose: 'replay' | 'reconcile';
}
interface Issued {
    readonly attempt: Attempt;
    readonly how: How;
    readonly role: string;
    readonly before?: Position;
    // Set when a link was opened by its address instead of being clicked.
    readonly shortcut?: Shortcut | undefined;
    // The network refuses every change while this attempt runs.
    readonly local?: boolean | undefined;
}
/** The control is there, but it cannot be used or told apart. */
function locked({ actions }: Observation, actionId: string): boolean {
    const found = actions.filter(({ id }) => id === actionId);
    return found.length > 1 || found.some(({ disabled, ambiguous }) => disabled || ambiguous);
}
// The adapter compares the page with this reading once more before it acts.
const RECENT_MS = 1000;
const held = (reason: string, settled = false): Outcome => ({ status: 'held', reason, settled });

/** Drives one browser. All progress goes through the journal before the next step starts. */
export class Navigator {
    readonly #service: Service;
    readonly #commands: CommandExecutor;
    #position: Position | undefined;
    #session: string | undefined;
    #seenAt = 0;
    // Controls whose page changed at the last moment. They get one more chance.
    readonly #missed = new Set<string>();
    constructor(
        readonly id: string,
        private readonly browser: BrowserPort,
        private readonly journal: RunJournal,
        private readonly aids: Aids
    ) {
        const { record, runtime } = journal;
        this.#service = new Service(record.plan.scope);
        this.#commands = new CommandExecutor(browser, runtime.clock, {
            evaluate: (action, o): Decision => record.policy.evaluate(action, o),
        });
    }
    get position(): Position | undefined {
        return this.#position;
    }
    /** The session that the open page was started with. */
    get session(): string | undefined {
        return this.#session;
    }
    /** The page may be anywhere after a refused result. The next task starts from the seed. */
    forget(): void {
        this.#position = undefined;
    }
    async close(): Promise<void> {
        this.#position = undefined;
        await this.browser.close();
    }
    /** Nothing when the page could not be read, which says nothing about the record. */
    async locate(marker: string): Promise<MarkerReading | undefined> {
        const read = async (): Promise<MarkerReading | undefined> => {
            try {
                return await this.browser.locate(marker);
            } catch {
                return undefined;
            }
        };
        return (await read()) ?? (await read());
    }

    /** Starts a clean context in the role. Only a verified session can open another role. */
    async open(role: string, how: How, shortcut?: Shortcut): Promise<Outcome> {
        const { record } = this.journal;
        const session = record.autonomy.session(role);
        const { scope, url } = record.plan;
        if (role !== scope.role && !session) return held('login-required');
        const actionId = shortcut?.link ?? 'seed';
        const attempt = this.journal.reserve(
            this.#intent(how, { actionId, from: null, effect: 'read', role }),
            how.lease
        );
        if (!attempt) return held('budget');
        this.#position = undefined;
        const ref = role === scope.role ? undefined : session;
        this.#session = ref?.id;
        const result = await this.#commands.open(attempt, () =>
            this.browser.open(shortcut?.url ?? url, record.scope, ref && { id: ref.id, role })
        );
        this.journal.runtime.probe?.('dispatched', attempt);
        return this.#conclude(result, { attempt, how, role, shortcut });
    }
    #intent(
        how: How,
        target: Pick<Attempt, 'actionId' | 'from' | 'effect'> & { role: string }
    ): Attempt {
        const { role, ...rest } = target;
        const { record } = this.journal;
        const known = target.from !== null && record.map.listedId(target.from, target.actionId);
        return {
            ...rest,
            id: 'a-' + randomUUID(),
            kind: how.kind,
            featureId: known === false ? null : known,
            startedAt: this.journal.now,
            status: 'Dispatching',
            reason: null,
            evidenceIds: [],
            // A lookup runs while the change it checks is still open, so it needs its own lane.
            workerId: how.kind === 'reconcile' ? this.id + '-check' : this.id,
            ...(how.lease ? { epoch: how.lease.epoch } : {}),
            ...(role === record.plan.scope.role ? {} : { role }),
        };
    }

    /** Goes the recorded way again. Steps that change data are refused before anything opens. */
    async travel(
        role: string,
        path: readonly Step[],
        lease?: Lease,
        purpose: 'replay' | 'reconcile' = 'replay'
    ): Promise<Outcome> {
        if (path.some((step) => isMutation(step.effect))) return held('restore-unavailable');
        const trip = { role, path, lease, purpose };
        const { shortcuts } = this.aids;
        const shortcut = shortcuts.along(role, path);
        if (!shortcut) return this.#follow(trip);
        const { way } = shortcut;
        const opened = await this.#follow({ ...trip, path: path.slice(way.length) }, shortcut);
        if (opened.status !== 'held' || opened.reason !== 'shortcut-mismatch') return opened;
        // The page looked different, so the full way decides what belongs there.
        const arrived = await this.#follow({ ...trip, path: way });
        if (arrived.status !== 'done') return arrived;
        shortcuts.compare(shortcut, arrived.after.state.id);
        return this.#repeat({ ...trip, path: path.slice(way.length) }, arrived);
    }
    async #follow(trip: Trip, shortcut?: Shortcut): Promise<Outcome> {
        const { role, lease, purpose } = trip;
        const kind = purpose === 'replay' ? 'restore' : purpose;
        return this.#repeat(trip, await this.open(role, { kind, lease }, shortcut));
    }
    async #repeat({ path, lease, purpose }: Trip, start: Outcome): Promise<Outcome> {
        let outcome = start;
        for (const step of path) {
            if (outcome.status !== 'done') return outcome;
            const how = { kind: purpose, input: step.input, lease, tolerant: true } as const;
            outcome = await this.act(step.actionId, how);
        }
        return outcome;
    }
    /** Reaches exactly the given state, or reports why the way there no longer exists. */
    async restore(
        target: { stateId: string; path: readonly Step[]; role: string },
        lease?: Lease
    ): Promise<Outcome | undefined> {
        if (this.#position?.state.id === target.stateId) return undefined;
        const outcome = await this.travel(target.role, target.path, lease);
        if (outcome.status === 'lost') return outcome;
        return this.#position?.state.id === target.stateId
            ? undefined
            : held('restore-unavailable');
    }

    async act(actionId: string, how: How): Promise<Outcome> {
        const ready = await this.#prepare(actionId, how);
        if (!('action' in ready)) return ready;
        const { action, ...before } = ready;
        const decision = this.journal.record.policy.evaluate(action, before.state.observation);
        if (decision.kind !== 'Allow') return held(decision.reason);
        const local = decision.withoutWrite === true;
        const moment = { ...before, action, effect: decision.effect, kind: how.kind, local };
        const refusal = this.aids.rules.refuse(moment);
        if (refusal !== undefined) return held(refusal);
        const attempt = this.journal.reserve(this.#plan(moment, how), how.lease);
        if (!attempt) return held('budget');
        const result = await this.#commands.dispatchOnce(attempt, before.state, action);
        this.journal.runtime.probe?.('dispatched', attempt);
        return this.#conclude(result, { attempt, how, role: before.role, before, local });
    }
    #plan(moment: Moment, how: How): Attempt {
        const { action, effect, role, state } = moment;
        const input =
            how.input ?? (action.kind === 'fill' ? this.aids.rules.input(moment) : undefined);
        const marker = this.aids.rules.marker(moment);
        return {
            ...this.#intent(how, { actionId: action.id, from: state.id, effect, role }),
            ...(input === undefined ? {} : { input }),
            ...(marker === undefined ? {} : { marker }),
        };
    }
    /** Re-reads the page, so the decision is about what is visible now. */
    async #prepare(
        actionId: string,
        how: How
    ): Promise<Outcome | (Position & { action: ActionSpec })> {
        const position = this.#position;
        if (!position) return held('state-mismatch');
        const memory = position.state.observation;
        const recent = this.journal.now - this.#seenAt < RECENT_MS;
        // Somebody may have unlocked the control since this worker last looked.
        const o = recent && !locked(memory, actionId) ? memory : await this.#observe();
        if (!o) {
            this.#position = undefined;
            return held('state-changed');
        }
        if (this.#signedOut(o, position.role)) return this.#lose();
        let state: UIState = { ...position.state, observation: o };
        if (this.journal.record.states.identify(o, position.role) !== position.state.id) {
            state = await this.#replan(o, position, how.lease);
            if (how.tolerant !== true) return held('state-changed');
        }
        if (!o.actions.some((a) => a.id === actionId)) return held('control-missing');
        if (locked(o, actionId)) return held('control-disabled');
        return { ...position, state, action: ExplorationAction.bind(actionId, state) };
    }
    #lose(): Outcome {
        this.#position = undefined;
        return { status: 'lost', settled: false };
    }
    #signedOut({ access }: Observation, role: string): boolean {
        if (role === this.journal.record.plan.scope.role) return false;
        return access?.kind === 'login-required' || access?.kind === 'anonymous';
    }
    async #observe(): Promise<Observation | undefined> {
        // Reading changes nothing, and one slow moment is enough to miss a time limit.
        const observation = (await this.#read()) ?? (await this.#read());
        if (!observation) {
            this.journal.record.warn('observation-failed');
            return undefined;
        }
        this.#seenAt = this.journal.now;
        return this.#service.contains(observation.url) ? observation : undefined;
    }
    async #read(): Promise<Observation | undefined> {
        try {
            return observationSchema.parse(await this.browser.observe());
        } catch {
            return undefined;
        }
    }
    // A late UI change is an independent observation. Do not invent an action or a transition.
    async #replan(o: Observation, { path, role }: Position, lease?: Lease): Promise<UIState> {
        const { record } = this.journal;
        const fresh = record.states.get(record.states.identify(o, role)) === undefined;
        const captured = await this.journal.capture(o, fresh ? this.browser : undefined);
        const refs = captured.evidence.map((e) => e.id);
        const state = record.states.describe(
            o,
            path.map((s) => s.actionId),
            refs,
            role
        );
        record.warn('state-changed');
        const change = {
            type: 'observed',
            attempt: null,
            role,
            path,
            before: null,
            beforeEvidenceIds: [],
            observation: o,
            ...captured,
            analysis: null,
            settles: null,
        } as const;
        await this.journal.commit('ObservationRecorded', [change], lease);
        this.#position = { state, path, role };
        return state;
    }

    async #conclude(result: DispatchResult, issued: Issued): Promise<Outcome> {
        if (result.status === 'rejected' && result.reason === 'session-unavailable') {
            await this.#fail(issued, 'Rejected', result.reason, 'requeued');
            return { status: 'lost', settled: issued.how.settles !== undefined };
        }
        if (result.status !== 'sent') {
            if (result.reason === 'rate-limited') this.journal.refused();
            const status = result.status === 'unknown' ? 'Unknown' : 'Rejected';
            return this.#fail(issued, status, result.reason, this.#verdict(issued, result.reason));
        }
        const o = await this.#observe();
        if (!o) return this.#fail(issued, 'Unknown', 'observation-failed');
        if (this.#signedOut(o, issued.role)) {
            const outcome = await this.#fail(issued, 'Unknown', 'session-expired', 'requeued');
            return outcome.status === 'held'
                ? { status: 'lost', settled: outcome.settled }
                : outcome;
        }
        const { shortcut, role } = issued;
        const id = this.journal.record.states.identify(o, role);
        if (shortcut && !this.aids.shortcuts.reaches(shortcut, id))
            return this.#fail(issued, 'Unknown', 'shortcut-mismatch');
        return this.#succeed(issued, o);
    }
    #verdict({ attempt }: Issued, reason: string): Settle {
        // Asking for a change without having the right to it only shows that the control writes.
        if (reason === 'rate-limited' || reason === 'write-needed') return 'requeued';
        if (reason !== 'stale-target' || this.#missed.has(attempt.actionId)) return 'held';
        this.#missed.add(attempt.actionId);
        return 'requeued';
    }
    async #fail(
        { attempt, how, before }: Issued,
        status: 'Unknown' | 'Rejected',
        reason: string,
        outcome: Settle = 'held'
    ): Promise<Outcome> {
        this.#position = undefined;
        if (status === 'Unknown' && isMutation(attempt.effect))
            return { status: 'uncertain', reason, attempt, path: before?.path ?? [] };
        const settles =
            how.settles === undefined ? null : { taskKey: how.settles, outcome, reason };
        const change = {
            type: 'failed',
            settles,
            attempt: { ...attempt, status, reason },
        } as const;
        await this.journal.commit('AttemptFinished', [change], how.lease);
        return held(reason, settles !== null);
    }
    async #succeed(issued: Issued, o: Observation): Promise<Outcome> {
        const { attempt, how, role, before } = issued;
        const { state, path, fresh, look } = await this.#capture(issued, o);
        const change = before ? difference(before.state.observation, o) : '';
        const { goal, lease } = how;
        const analysis = fresh
            ? await this.aids.analyst.analyze(state, { change, goal, lease })
            : null;
        const local = issued.local === true ? ({ local: true } as const) : {};
        const { evidenceIds } = state;
        const finished: Attempt = { ...attempt, ...local, status: 'Observed', evidenceIds };
        const observed = this.#observed({ ...issued, attempt: finished }, state, path);
        // Domain records below change before the commit, so the claim must be certain first.
        if (lease) this.journal.renew(lease);
        const seen = { state, path, analysis, attempt: finished };
        const changes = [
            { ...observed, ...look, analysis },
            ...(fresh ? this.aids.rules.examine(seen) : []),
            ...(how.extra?.(state, finished) ?? []),
        ];
        await this.journal.commit('ObservationRecorded', changes, lease);
        const kept = before?.state.id === state.id ? before.path : path;
        this.#position = { state, path: kept, role };
        return { status: 'done', attempt: finished, after: this.#position };
    }
    async #capture(issued: Issued, o: Observation) {
        const { role } = issued;
        const { states } = this.journal.record;
        const to = states.identify(o, role);
        const fresh = states.get(to) === undefined;
        const captured = await this.journal.capture(o, fresh ? this.browser : undefined);
        const path = this.#extend(issued, to);
        const steps = path.map((step) => step.actionId);
        const ids = captured.evidence.map((e) => e.id);
        const state = states.describe(o, steps, ids, role);
        const measured = fresh ? await this.#look(state) : {};
        return { state, path, fresh, look: { ...captured, ...measured } };
    }
    /** Screens of one kind look alike, so the first one is measured for all of them. */
    async #look(state: UIState): Promise<{ readonly appearance?: Appearance }> {
        if (this.journal.record.states.measured(state)) return {};
        const appearance = await this.browser.appearance().catch((): undefined => {
            return;
        });
        return appearance === undefined ? {} : { appearance };
    }
    #observed({ attempt, how, role, before }: Issued, state: UIState, path: readonly Step[]) {
        const { settles: taskKey } = how;
        const settled = { outcome: 'completed', reason: null } as const;
        return {
            type: 'observed',
            attempt,
            role,
            path,
            before: before?.state.observation ?? null,
            beforeEvidenceIds: before?.state.evidenceIds ?? [],
            observation: state.observation,
            settles: taskKey === undefined ? null : { ...settled, taskKey },
        } as const;
    }
    #extend({ attempt, before, shortcut, local }: Issued, to: string): readonly Step[] {
        if (shortcut) return shortcut.way.with(-1, { ...shortcut.last, to });
        if (!before) return [];
        const { actionId, input } = attempt;
        // What changed only the page can be repeated to get back here.
        const effect = local === true ? 'ui' : attempt.effect;
        const step = { actionId, effect, to, from: before.state.id };
        return [...before.path, input === undefined ? step : { ...step, input }];
    }
}
