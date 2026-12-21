import type { ActionSpec, Effect, Pending, UIState, ReportView } from '@ade/contracts';
import {
    BreadthFirstStrategy,
    DepthFirstStrategy,
    type Candidate,
    type ExecutionPolicy,
} from '@ade/exploration';

export interface Step {
    readonly actionId: string;
    readonly from: string;
    readonly to: string;
    readonly effect: Effect;
}
export interface Task extends Candidate {
    readonly stateId: string;
    readonly path: readonly Step[];
    readonly actionId: string;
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
    const cost = ['create', 'update', 'delete'].includes(effect) ? -4 : 0;
    const interaction =
        action.kind === 'hover' ? 3 : action.kind === 'fill' || action.kind === 'select' ? 2 : 0;
    const ai = rank === -1 ? 0 : 4 / (1 + rank);
    return focus + cost + interaction + ai + (action.href === undefined ? 0 : 3);
}
export class TaskScheduler {
    readonly #queued = new Map<string, Task>();
    readonly #seen = new Set<string>();
    readonly #tried = new Set<string>();
    readonly #held = new Map<string, Pending>();
    readonly #breadth = new BreadthFirstStrategy();
    readonly #depth = new DepthFirstStrategy();
    constructor(
        private readonly policy: ExecutionPolicy,
        private readonly strategy: ReportView['strategy'],
        private readonly maxDepth: number
    ) {}
    offer(
        state: UIState,
        path: readonly Step[],
        priority: readonly string[],
        previous?: UIState
    ): void {
        for (const a of state.observation.actions) {
            const key = state.id + '/' + a.id;
            if (this.#seen.has(key)) continue;
            const d = this.policy.evaluate(a, state.observation);
            const reason = d.kind === 'Allow' ? this.prune(a, path) : d.reason;
            if (reason !== undefined) {
                this.hold({ stateId: state.id, actionId: a.id, reason });
                continue;
            }
            this.#held.delete(key);
            this.#seen.add(key);
            const score = priorityScore(a, d.effect, priority.indexOf(a.id), previous);
            this.#queued.set(key, {
                stateId: state.id,
                actionId: a.id,
                path,
                depth: path.length + 1,
                seq: this.#seen.size,
                score,
            });
        }
    }
    private prune(a: ActionSpec, path: readonly Step[]): string | undefined {
        if (path.length >= this.maxDepth) return 'depth-limit';
        if (a.filled === true && a.kind === 'fill') return 'already-filled';
        if (a.selected === true && a.kind === 'click') return 'already-selected';
        return undefined;
    }
    hold(entry: Pending): void {
        this.#held.set(entry.stateId + '/' + entry.actionId, entry);
    }
    pending(): readonly Pending[] {
        const queue = Array.from(this.#queued.values(), ({ actionId, stateId }) => ({
            actionId,
            stateId,
            reason: 'queued',
        }));
        return [...this.#held.values(), ...queue];
    }
    hasFreshWork(): boolean {
        for (const task of this.#queued.values()) if (!this.#tried.has(task.actionId)) return true;
        return false;
    }
    completed(task: Task): void {
        this.#tried.add(task.actionId);
    }
    next(current: string | undefined): Task | undefined {
        const tasks = Array.from(this.#queued.values(), (t) => ({
            ...t,
            score: t.score + (current === t.stateId ? 2 : 0),
        }));
        const fresh = tasks.filter((t) => !this.#tried.has(t.actionId));
        const ready = fresh.length > 0 ? fresh : tasks;
        const strategy =
            this.strategy === 'bfs' ||
            (this.strategy === 'mixed' && ready.some((t) => t.depth === 1))
                ? this.#breadth
                : this.#depth;
        const task = strategy.select(ready);
        if (task !== undefined) {
            this.#queued.delete(task.stateId + '/' + task.actionId);
        }
        return task;
    }
}
