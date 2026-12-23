import { z } from 'zod';
import {
    effectSchema,
    id,
    inputSchema,
    n,
    pendingSchema,
    stepSchema,
    text,
    type ActionSpec,
    type Effect,
    type InputChoice,
    type Pending,
    type PlanRecord,
    type ReportView,
    type Step,
    type UIState,
} from '@ade/contracts';
import {
    BreadthFirstStrategy,
    CoverageStrategy,
    DepthFirstStrategy,
    ScenarioStrategy,
    type ExecutionPolicy,
    type ExplorationStrategy,
} from '@ade/exploration';

export type { Step } from '@ade/contracts';
const taskSchema = z
    .strictObject({
        key: text,
        stateId: id,
        actionId: id,
        role: id,
        effect: effectSchema,
        path: z.array(stepSchema).readonly(),
        depth: n,
        seq: n,
        score: z.number(),
        input: inputSchema.optional(),
        planId: id.optional(),
        plan: n.optional(),
        doubt: n.optional(),
        // Brought back on purpose, so it runs even if an earlier run already confirmed it.
        due: z.boolean().optional(),
        // Leads to a page, which may look different to somebody else.
        link: z.literal(true).optional(),
    })
    .readonly();
export type Task = z.infer<typeof taskSchema>;
const mementoSchema = z.strictObject({
    queued: z.array(taskSchema),
    seen: z.array(text),
    tried: z.array(id),
    // Links by the role that followed them. Absent in checkpoints of earlier versions.
    followed: z.array(text).optional(),
    held: z.array(z.strictObject({ entry: pendingSchema, task: taskSchema.nullable() })),
    seq: n,
});
export type SchedulerMemento = z.infer<typeof mementoSchema>;
type Held = Readonly<{ entry: Pending; task: Task | null }>;

const mutating: ReadonlySet<Effect> = new Set(['create', 'update', 'delete']);
export function isMutation(effect: Effect): boolean {
    return mutating.has(effect);
}
/** Held by the task that changes data for a role, until its result has been looked up. */
export function accountLock(role: string): string {
    return 'account:' + role;
}
/** An incremental run sees no reason to use the control again. It is reported as open. */
export const POSTPONED = 'left-for-later';
const policyHeld = /^(?:permission-|isolation-required|ownership-)/u;
function follower({ role, actionId }: Task): string {
    return role + ' ' + actionId;
}
function changes(path: readonly Step[]): boolean {
    return path.some((step) => isMutation(step.effect));
}
export function taskKey(stateId: string, actionId: string, input?: InputChoice): string {
    return [stateId, actionId, ...(input ? [input.partition] : [])].join('/');
}

function priorityScore(
    action: ActionSpec,
    effect: Effect,
    rank: number,
    previous?: UIState
): number {
    const justRevealed =
        previous !== undefined &&
        !previous.observation.actions.some((item) => item.id === action.id && !item.disabled);
    const focus = justRevealed ? 6 : 0;
    const cost = isMutation(effect) ? -4 : 0;
    const interaction =
        action.kind === 'hover' ? 3 : action.kind === 'fill' || action.kind === 'select' ? 2 : 0;
    const ai = rank === -1 ? 0 : 4 / (1 + rank);
    // Declared controls come first. A drawing may turn out to be a mere picture.
    const guess = action.visual === undefined ? 0 : action.visual.kind === 'shape' ? -3 : -5;
    return focus + cost + interaction + ai + guess + (action.href === undefined ? 0 : 3);
}

interface Settled {
    readonly actionId: string;
    readonly input: InputChoice | undefined;
}
export interface Selection {
    readonly current?: string | undefined;
    // False for tasks another worker excludes: a missing session or a locked record.
    readonly claimable?: (task: Task) => boolean;
    readonly doubt?: ((task: Task) => number) | undefined;
    // True on a page where another worker is busy. Going there means building it up again.
    readonly crowded?: ((task: Task) => boolean) | undefined;
}

/** Owns the work queue. A task is queued, active in one worker, held with a reason, or settled. */
export class TaskScheduler {
    readonly #queued = new Map<string, Task>();
    readonly #active = new Map<string, Task>();
    readonly #seen = new Set<string>();
    readonly #tried = new Set<string>();
    readonly #followed = new Set<string>();
    readonly #held = new Map<string, Held>();
    readonly #breadth = new BreadthFirstStrategy();
    readonly #depth = new DepthFirstStrategy();
    readonly #scenario = new ScenarioStrategy();
    readonly #coverage = new CoverageStrategy();
    #policy: ExecutionPolicy;
    #seq = 0;
    #last: Task | undefined;
    constructor(
        policy: ExecutionPolicy,
        private readonly strategy: ReportView['strategy'],
        private readonly maxDepth: number,
        private readonly role = 'guest'
    ) {
        this.#policy = policy;
    }
    offer(
        state: UIState,
        path: readonly Step[],
        priority: readonly string[],
        previous?: UIState
    ): void {
        for (const action of state.observation.actions) {
            const key = taskKey(state.id, action.id);
            if (this.#seen.has(key)) {
                this.#improve(key, path);
                continue;
            }
            const score = priorityScore(
                action,
                this.#policy.evaluate(action, state.observation).effect,
                priority.indexOf(action.id),
                previous
            );
            const way = this.#within(key, path);
            this.#admit(this.#task(state, action, way, score), state, action);
        }
    }
    /** A control that waits for an answer keeps a way that is short enough to be used later. */
    #within(key: string, path: readonly Step[]): readonly Step[] {
        const known = this.#held.get(key)?.task?.path;
        return path.length >= this.maxDepth && known && known.length < path.length ? known : path;
    }
    // A screen first reached through a change becomes repeatable once reading leads there too.
    #improve(key: string, path: readonly Step[]): void {
        const held = this.#held.get(key);
        const task = this.#queued.get(key) ?? held?.task;
        if (!task || !changes(task.path) || changes(path)) return;
        const better = { ...task, path, depth: path.length + 1 };
        if (held && held.entry.reason !== 'restore-unavailable')
            this.#held.set(key, { ...held, task: better });
        else {
            this.#held.delete(key);
            this.#queued.set(key, better);
        }
    }
    #task(state: UIState, action: ActionSpec, path: readonly Step[], score: number): Task {
        this.#seq++;
        return {
            key: taskKey(state.id, action.id),
            stateId: state.id,
            actionId: action.id,
            role: state.role ?? this.role,
            effect: this.#policy.evaluate(action, state.observation).effect,
            path,
            depth: path.length + 1,
            seq: this.#seq,
            score,
            ...(action.href === undefined ? {} : { link: true }),
        };
    }
    #admit(task: Task, state: UIState, action: ActionSpec): void {
        const decision = this.#policy.evaluate(action, state.observation);
        const reason = decision.kind === 'Allow' ? this.#prune(action, task.path) : decision.reason;
        if (reason !== undefined) {
            const entry = { stateId: state.id, actionId: action.id, reason };
            this.#held.set(task.key, { entry, task });
            return;
        }
        this.#held.delete(task.key);
        this.#seen.add(task.key);
        this.#queued.set(task.key, task);
    }
    #prune(a: ActionSpec, path: readonly Step[]): string | undefined {
        if (path.length >= this.maxDepth) return 'depth-limit';
        if (a.filled === true && a.kind === 'fill') return 'already-filled';
        if (a.selected === true && a.kind === 'click') return 'already-selected';
        return undefined;
    }
    /** Independent samples around declared limits. They never replace the ordinary valid input. */
    offerInputs(
        base: Pick<Task, 'stateId' | 'actionId' | 'role' | 'path'>,
        input: InputChoice
    ): void {
        const key = taskKey(base.stateId, base.actionId, input);
        // One sample per control and partition. The same field on another screen adds nothing.
        const sample = ['input', base.actionId, input.partition].join('/');
        if (this.#seen.has(sample)) return;
        this.#seen.add(sample);
        this.#seq++;
        const depth = base.path.length + 1;
        // Low doubt keeps experiments behind unexplored and weakly supported features.
        this.#queued.set(key, {
            ...base,
            key,
            input,
            depth,
            effect: 'input',
            seq: this.#seq,
            score: 0,
            doubt: 1,
        });
    }
    offerPlan(plan: PlanRecord, path: readonly Step[]): void {
        const [first] = plan.steps;
        const key = 'plan/' + plan.id;
        const stateId = first?.stateId ?? null;
        if (!first || stateId === null || this.#seen.has(key)) return;
        this.#seen.add(key);
        this.#seq++;
        this.#queued.set(key, {
            key,
            stateId,
            actionId: first.actionId,
            role: plan.role,
            effect: plan.steps.some((s) => isMutation(s.effect)) ? 'create' : first.effect,
            path,
            depth: path.length + 1,
            seq: this.#seq,
            score: 0,
            planId: plan.id,
            plan: plan.origin === 'model' ? 1 : 0,
        });
    }
    hold(entry: Pending): void {
        const key = taskKey(entry.stateId, entry.actionId);
        this.#park(key, entry);
    }
    #park(key: string, entry: Pending): void {
        const waiting = this.#active.get(key) ?? this.#queued.get(key) ?? this.#held.get(key)?.task;
        // The link worked, but the page behind it was closed. It has to be used again later.
        const closed = entry.reason === 'forbidden' && this.#last?.key === key;
        const task = waiting ?? (closed ? this.#last : undefined) ?? null;
        this.#active.delete(key);
        this.#queued.delete(key);
        this.#held.set(key, { entry, task });
    }
    /** Applies the outcome of a claimed task, live or while replaying the ledger. */
    settle(key: string, outcome: 'completed' | 'held' | 'requeued', reason: string | null): void {
        const task = this.#active.get(key) ?? this.#queued.get(key);
        if (!task) return;
        this.#active.delete(key);
        this.#queued.delete(key);
        if (outcome === 'requeued') this.#queued.set(key, task);
        else if (outcome === 'held') {
            const entry = {
                stateId: task.stateId,
                actionId: task.actionId,
                reason: reason ?? 'held',
            };
            this.#held.set(key, { entry, task });
        } else if (task.input === undefined) {
            this.#finish(task);
            this.#last = task;
        }
    }
    /** Removes a waiting task whose work was just done on the way to something else. */
    skip(stateId: string, { actionId, input }: Settled): void {
        if ((input?.partition ?? 'valid') !== 'valid') return;
        const key = taskKey(stateId, actionId);
        const task = this.#queued.get(key);
        if (!task) return;
        this.#queued.delete(key);
        this.#finish(task);
    }
    #finish(task: Task): void {
        this.#tried.add(task.actionId);
        this.#followed.add(follower(task));
    }
    completed(task: Task): void {
        this.settle(task.key, 'completed', null);
    }
    /** Returns blocked work to the queue once its condition has been verified. */
    release(entries: readonly { stateId: string; actionId: string }[]): number {
        let released = 0;
        for (const { stateId, actionId } of entries) {
            const key = taskKey(stateId, actionId);
            const task = this.#held.get(key)?.task;
            this.#held.delete(key);
            if (!task) continue;
            this.#seen.add(key);
            this.#tried.delete(actionId);
            this.#followed.delete(follower(task));
            this.#queued.set(key, { ...task, due: true });
            released++;
        }
        return released;
    }
    /** Parks what can be left for later, and brings it back once that is no longer true. */
    review(postpones: (task: Task) => boolean): void {
        for (const [key, { entry, task }] of this.#held)
            if (entry.reason === POSTPONED && task && !postpones(task)) {
                this.#held.delete(key);
                this.#queued.set(key, task);
            }
        for (const [key, task] of this.#queued) {
            if (task.planId !== undefined || task.due === true || !postpones(task)) continue;
            this.#queued.delete(key);
            const { stateId, actionId } = task;
            this.#held.set(key, { entry: { stateId, actionId, reason: POSTPONED }, task });
        }
    }
    /** Forgets blocked work on a record that no longer exists. */
    dismiss(actionId: string): void {
        for (const [key, { entry }] of this.#held)
            if (entry.actionId === actionId) this.#held.delete(key);
    }
    /** Uses another policy from now on, without looking at earlier decisions again. */
    follow(policy: ExecutionPolicy): void {
        this.#policy = policy;
    }
    /** Re-evaluates every unsettled task. Granted work starts, revoked work stops waiting. */
    adopt(policy: ExecutionPolicy, stateOf: (id: string) => UIState | undefined): void {
        this.follow(policy);
        const held = [...this.#held.values()].filter(({ entry }) => policyHeld.test(entry.reason));
        const tasks = [...held.flatMap(({ task }) => task ?? []), ...this.#queued.values()];
        for (const task of tasks) {
            if (task.planId !== undefined) continue;
            const state = stateOf(task.stateId);
            const action = state?.observation.actions.find((a) => a.id === task.actionId);
            if (!state || !action) continue;
            const decision = policy.evaluate(action, state.observation);
            const verified = decision.kind !== 'Allow' && !policyHeld.test(decision.reason);
            // Released by a check of the live page, which the stored screen does not show.
            if (verified && this.#queued.has(task.key)) continue;
            this.#queued.delete(task.key);
            this.#admit({ ...task, effect: decision.effect }, state, action);
        }
    }
    pending(): readonly Pending[] {
        return this.#entries([...this.#queued.values()]);
    }
    /** Also counts claimed tasks. They are not done, and a crash would return them. */
    outstanding(): readonly Pending[] {
        const open = [...this.#queued.values(), ...this.#active.values()];
        return this.#entries(open.toSorted((a, b) => a.seq - b.seq));
    }
    /** One entry per control, although it may have further tasks for other inputs. */
    #entries(open: readonly Task[]): readonly Pending[] {
        const entries = new Map<string, Pending>();
        for (const [key, { entry }] of this.#held) {
            const control = taskKey(entry.stateId, entry.actionId);
            if (key === control || !entries.has(control)) entries.set(control, entry);
        }
        for (const { planId, stateId, actionId } of open) {
            const control = taskKey(stateId, actionId);
            if (planId === undefined && !entries.has(control))
                entries.set(control, { stateId, actionId, reason: 'queued' });
        }
        return [...entries.values()];
    }
    active(): readonly Task[] {
        return [...this.#active.values()];
    }
    heldFor(reason: string): readonly Pending[] {
        return [...this.#held.values()]
            .map(({ entry }) => entry)
            .filter((e) => e.reason === reason);
    }
    keyOf(stateId: string, actionId: string): string | undefined {
        const key = taskKey(stateId, actionId);
        return this.#queued.has(key) ? key : undefined;
    }
    /** True while the control still has a chance to run in this process. */
    waits(stateId: string, actionId: string): boolean {
        const key = taskKey(stateId, actionId);
        return this.#queued.has(key) || this.#active.has(key);
    }
    #fresh(task: Task): boolean {
        return task.planId !== undefined || !this.#tried.has(task.actionId);
    }
    /** A member may find something else behind a link that a visitor has already followed. */
    #unfollowed(task: Task): boolean {
        return task.link === true && !this.#followed.has(follower(task));
    }
    hasFreshWork(role?: string): boolean {
        for (const task of [...this.#queued.values(), ...this.#active.values()])
            if (task.input === undefined && this.#fresh(task) && (role ?? task.role) === task.role)
                return true;
        return false;
    }
    /** Pages that a role has not opened yet, although another one has. */
    hasUnfollowedLinks(): boolean {
        for (const task of [...this.#queued.values(), ...this.#active.values()])
            if (this.#unfollowed(task)) return true;
        return false;
    }
    next(current?: string | Selection): Task | undefined {
        const selection = typeof current === 'object' ? current : { current };
        const tasks = this.#ready(selection);
        const task = this.#choose(tasks, selection);
        if (task === undefined) return undefined;
        const original = this.#queued.get(task.key);
        if (!original) throw new Error('Strategy returned an unknown task');
        this.#queued.delete(task.key);
        this.#active.set(task.key, original);
        return original;
    }
    #ready({ current, claimable, doubt }: Selection): readonly Task[] {
        const tasks: Task[] = [];
        for (const task of this.#queued.values()) {
            if (claimable?.(task) === false) continue;
            const score = task.score + (current === task.stateId ? 2 : 0);
            const weight = (task.doubt ?? 0) + (doubt?.(task) ?? 0);
            tasks.push({ ...task, score, ...(weight > 0 ? { doubt: weight } : {}) });
        }
        return tasks;
    }
    #choose(tasks: readonly Task[], selection: Selection): Task | undefined {
        const active = [...this.#active.values()].filter((t) => t.input === undefined);
        const busy = new Set(active.map(({ actionId }) => actionId));
        const open = tasks.filter(
            (t) => t.input === undefined && t.planId === undefined && !busy.has(t.actionId)
        );
        const fresh = open.filter((t) => this.#fresh(t));
        const links = open.filter((t) => this.#unfollowed(t));
        // Work in progress may reveal new controls, so repeating known ones can wait for it.
        const repeats = active.some((t) => this.#fresh(t)) ? [] : open;
        const strategies: readonly (readonly [ExplorationStrategy, readonly Task[]])[] = [
            [this.#wide(fresh), this.#near(fresh, selection)],
            [this.#scenario, tasks],
            [this.#wide(links), this.#near(links, selection)],
            [this.#coverage, tasks],
            [this.#wide(repeats), repeats],
        ];
        for (const [strategy, candidates] of strategies) {
            const task = strategy.select(candidates);
            if (task) return task;
        }
        return undefined;
    }
    /** Finishes the open page first and leaves the pages of other workers to them. */
    #near(ready: readonly Task[], { current, crowded }: Selection): readonly Task[] {
        if (this.#wide(ready) === this.#breadth) return ready;
        const here = ready.filter((t) => t.stateId === current);
        if (here.length > 0) return here;
        const apart = ready.filter((t) => crowded?.(t) !== true);
        return apart.length > 0 ? apart : ready;
    }
    #wide(ready: readonly Task[]): ExplorationStrategy {
        return this.strategy === 'bfs' ||
            (this.strategy === 'mixed' && ready.some((t) => t.depth === 1))
            ? this.#breadth
            : this.#depth;
    }
    /** A claimed task is saved as queued: whoever restores it must claim it again. */
    memento(): SchedulerMemento {
        return {
            queued: [...this.#queued.values(), ...this.#active.values()],
            seen: [...this.#seen],
            tried: [...this.#tried],
            followed: [...this.#followed],
            held: [...this.#held.values()],
            seq: this.#seq,
        };
    }
    restore(value: unknown): void {
        const saved = mementoSchema.parse(value);
        if (this.#seq > 0) throw new Error('Scheduler is already in use');
        for (const task of saved.queued) this.#queued.set(task.key, task);
        for (const key of saved.seen) this.#seen.add(key);
        for (const actionId of saved.tried) this.#tried.add(actionId);
        for (const key of saved.followed ?? []) this.#followed.add(key);
        for (const { entry, task } of saved.held)
            this.#held.set(task?.key ?? taskKey(entry.stateId, entry.actionId), { entry, task });
        this.#seq = saved.seq;
    }
}
