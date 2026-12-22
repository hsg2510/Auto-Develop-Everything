import type { ProblemReport } from '@ade/contracts';
import type { Launched } from '@ade/sdk';
import { Problem, problemOf } from './problem.js';

type Ref = Launched['ref'];
// Every exploration drives its own browser windows.
const MAX_RUNS = 2;

/** Work that goes on after the request was answered. */
export class Jobs {
    readonly #explorations = new Map<string, Promise<unknown>>();
    readonly #starts = new Set<Promise<Launched>>();
    readonly #orders = new Set<Promise<unknown>>();
    readonly #problems = new Map<string, ProblemReport>();
    constructor(private readonly log: (line: string) => void) {}
    async explore(start: () => Promise<Launched>): Promise<Ref> {
        if (this.#explorations.size + this.#starts.size >= MAX_RUNS)
            throw new Problem(
                409,
                'busy',
                `동시에 ${String(MAX_RUNS)}개까지 탐색합니다. 하나가 끝난 뒤 다시 시도하세요.`,
                true
            );
        const starting = start();
        this.#starts.add(starting);
        try {
            const { ref, done } = await starting;
            this.#problems.delete(ref.runId);
            const watched = this.#watch(ref.runId, done).finally(() => {
                this.#explorations.delete(ref.runId);
            });
            this.#explorations.set(ref.runId, watched);
            return ref;
        } finally {
            this.#starts.delete(starting);
        }
    }
    /** Carries out an order whose effect shows up in the run itself. */
    order(runId: string, work: () => Promise<unknown>): void {
        this.#problems.delete(runId);
        const watched = this.#watch(runId, work()).finally(() => this.#orders.delete(watched));
        this.#orders.add(watched);
    }
    problem(runId: string): ProblemReport | null {
        return this.#problems.get(runId) ?? null;
    }
    async #watch(runId: string, work: Promise<unknown>): Promise<void> {
        try {
            await work;
        } catch (error) {
            const problem = problemOf(error);
            this.#problems.set(runId, problem.report());
            this.log(`${problem.correlationId} ${runId} ${problem.code}`);
        }
    }
    /** Pauses what still explores, so that it can be resumed after the next start. */
    async stop(pause: (runId: string) => Promise<unknown>): Promise<void> {
        // A run that is just being created would otherwise go on without its store.
        await Promise.allSettled(this.#starts);
        const running = [...this.#explorations.keys()];
        await Promise.allSettled(running.map(async (runId) => pause(runId)));
        await Promise.allSettled([...this.#explorations.values(), ...this.#orders]);
    }
}
