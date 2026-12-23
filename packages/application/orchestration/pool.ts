import { setTimeout as delay } from 'node:timers/promises';
import type { Decision, RunCommand, StopReason } from '@ade/contracts';
import type { Frontier } from './frontier.js';
import type { Abandoned, RunJournal, Work } from './journal.js';
import type { RequestDesk } from './requests.js';
import type { RequestResolver } from './resolver.js';
import { POSTPONED, accountLock, isMutation, type Task } from './scheduler.js';
import type { Desks, Worker } from './worker.js';

export type Ending =
    | { readonly type: 'finish'; readonly reason: StopReason }
    | { readonly type: 'pause' | 'wait' };
export interface PoolDesks extends Desks {
    readonly requests: RequestDesk;
    readonly frontier: Frontier;
    readonly resolver: RequestResolver;
}
type Answer = Extract<RunCommand, { type: 'resolve' }>;
const POLL_MS = 250;
const signal = () => Promise.withResolvers<null>();

/**
 * Hands leased tasks to the workers until nothing is left. All decisions happen on one thread
 * between two awaits, so workers share the queue and the budget without further locks.
 */
export class WorkerPool {
    #ending: Ending | undefined;
    #failure: Error | undefined;
    #active = 0;
    // One worker decides whether the run is over. The others stand still meanwhile.
    #closing = false;
    readonly #answers: Answer[] = [];
    #answering = false;
    // Workers whose lost change is still being looked up by somebody else.
    readonly #abandoned = new Set<string>();
    #deepening = false;
    #deepenedAt = -1;
    #wake = signal();
    constructor(
        private readonly journal: RunJournal,
        private readonly workers: readonly Worker[],
        private readonly desks: PoolDesks
    ) {}
    async run(): Promise<Ending> {
        await Promise.all(this.workers.map(async (worker) => this.#drive(worker)));
        // The database may be behind memory now, so nothing more is written. Resume continues.
        if (this.#failure !== undefined) throw this.#failure;
        return this.#ending ?? { type: 'finish', reason: 'Failed' };
    }
    async #drive(worker: Worker): Promise<void> {
        try {
            for (;;) {
                const work = await this.#next(worker);
                if (!work) return;
                try {
                    await worker.perform(work);
                } finally {
                    this.#leave();
                }
            }
        } catch (error) {
            this.#failure ??= error instanceof Error ? error : new Error('Worker failed');
            this.#end({ type: 'finish', reason: 'Failed' });
        }
    }
    #end(ending: Ending): void {
        this.#ending ??= ending;
        this.#notify();
    }
    /** A long run outlives a service that needs a break. It goes on when the user resumes it. */
    #halt(reason: StopReason): void {
        const { run } = this.journal.record;
        if (reason !== 'RateLimited' || !run.unlimited) this.#end({ type: 'finish', reason });
        else {
            this.journal.record.warn('rate-limited');
            this.#end({ type: 'pause' });
        }
    }
    #notify(): void {
        this.#wake.resolve(null);
        this.#wake = signal();
    }
    async #occupied<T>(run: () => Promise<T>): Promise<T> {
        this.#active++;
        try {
            return await run();
        } finally {
            this.#leave();
        }
    }
    #leave(): void {
        this.#active--;
        this.#notify();
    }
    async #idle(): Promise<void> {
        await Promise.race([this.#wake.promise, delay(POLL_MS)]);
    }

    async #next(worker: Worker): Promise<Work | undefined> {
        const { scheduler } = this.journal.record;
        for (;;) {
            if (this.#closing || this.#abandoned.has(worker.id)) {
                await this.#idle();
                continue;
            }
            await this.#intake(worker);
            if (this.#ending) return undefined;
            const halted = this.journal.stop();
            if (halted !== null && halted !== 'Stalled') {
                this.#halt(halted);
                return undefined;
            }
            if (await this.#signIn(worker)) continue;
            // Others may still repeat known controls. Waiting for all of them would take forever.
            const saving = this.#saving();
            if (!saving && !scheduler.hasFreshWork() && (await this.#extend(worker))) continue;
            const work = halted === null && !saving ? this.#claim(worker) : undefined;
            if (work) {
                // Counted before anyone else runs, or an idle worker would end the run now.
                this.#active++;
                return work;
            }
            await (this.#active > 0 ? this.#idle() : this.#close(worker, halted));
        }
    }
    async #close(worker: Worker, halted: StopReason | null): Promise<void> {
        this.#closing = true;
        try {
            await this.#occupied(async () => this.#conclude(worker, halted));
        } finally {
            this.#closing = false;
        }
    }
    /**
     * Public work goes first, but signing in may not wait until the budget is gone. Without a
     * budget there is no such moment, so the user is asked while still at hand.
     */
    async #signIn(worker: Worker): Promise<boolean> {
        const { sessions } = this.desks;
        const { scheduler, plan } = this.journal.record;
        if (!sessions.due()) return false;
        const early = this.journal.record.run.unlimited || this.#halfUsed;
        if (scheduler.hasFreshWork(plan.scope.role) && !early) return false;
        const attended = plan.mode === 'interactive';
        await this.#occupied(async () => sessions.establish(worker.navigator, attended));
        return true;
    }
    get #halfUsed(): boolean {
        const { run } = this.journal.record;
        const { used, limits } = run.snapshot();
        return (
            used * 2 >= limits.maxActions ||
            run.activeMs(this.journal.now) * 2 >= limits.maxDurationMs
        );
    }
    /** Without a user at hand, the other half is kept for what a login opens up. */
    #saving(): boolean {
        const { plan } = this.journal.record;
        return plan.mode !== 'interactive' && this.#halfUsed && this.desks.sessions.asking();
    }
    get #sequence(): number {
        return this.journal.record.run.snapshot().seq;
    }
    async #extend(worker: Worker): Promise<boolean> {
        // Without anything new since the last attempt, the workers would take turns for ever.
        if (this.#deepening || this.#deepenedAt === this.#sequence) return false;
        // The change that is being looked up may be the data that seems to be missing.
        if (this.#abandoned.size > 0) return false;
        this.#deepening = true;
        try {
            return await this.#occupied(async () => this.#deepen(worker));
        } finally {
            this.#deepenedAt = this.#sequence;
            this.#deepening = false;
        }
    }
    async #deepen(worker: Worker): Promise<boolean> {
        const { frontier } = this.desks;
        return (await frontier.plan()) || (await frontier.supply(worker.navigator));
    }
    #claim(worker: Worker): Work | undefined {
        const { sessions } = this.desks;
        const { record, leases } = this.journal;
        const task = record.scheduler.next({
            current: worker.navigator.position?.state.id,
            claimable: (item) =>
                sessions.ready(item.role) && leases.available(item.key, this.#locks(item)),
            doubt: this.#doubt(),
            crowded: this.#crowded(),
        });
        return task && this.journal.claim(worker.id, task, this.#locks(task));
    }
    // One change at a time per account. Reading never waits.
    #locks(task: Task): readonly string[] {
        return isMutation(task.effect) ? [accountLock(task.role)] : [];
    }
    #crowded(): (task: Task) => boolean {
        const { scheduler, states } = this.journal.record;
        const page = ({ stateId, role }: Task) =>
            role + ' ' + (states.get(stateId)?.template ?? '');
        const taken = new Set(scheduler.active().map((task) => page(task)));
        return (task) => taken.has(page(task));
    }
    #doubt(): ((task: Task) => number) | undefined {
        const { scheduler, map } = this.journal.record;
        if (scheduler.hasFreshWork()) return undefined;
        const weak = new Set(
            map
                .snapshot()
                .features.filter(({ levels }) => !levels.includes('Observed'))
                .flatMap(({ actionIds }) => actionIds)
        );
        return ({ actionId }) => (weak.has(actionId) ? 1 : 0);
    }

    async #conclude(worker: Worker, halted: StopReason | null): Promise<void> {
        const { frontier, requests } = this.desks;
        if (!this.#saving() && (await this.#deepen(worker))) return;
        await frontier.askPermissions();
        const { scheduler, plan } = this.journal.record;
        if (requests.open().some(({ status }) => status !== 'Deferred')) {
            if (plan.mode === 'interactive') await this.#attend();
            else this.#end({ type: 'wait' });
            return;
        }
        const waiting = scheduler.pending().some(({ reason }) => reason !== POSTPONED);
        const reason = halted ?? (waiting ? 'Waiting' : 'Exhausted');
        this.#end({ type: 'finish', reason });
    }
    /** Keeps the process open for answers. The active clock stands still meanwhile. */
    async #attend(): Promise<void> {
        const { signal } = this.journal.runtime;
        await this.journal.commit('RunWaiting', [{ type: 'waiting' }]);
        this.#collect();
        while (this.#answers.length === 0 && !this.#ending && !signal.aborted) {
            await delay(POLL_MS);
            this.#collect();
        }
        await this.journal.commit('RunResumed', [{ type: 'resumed' }]);
    }

    async #intake(worker: Worker): Promise<void> {
        this.#collect();
        await this.#recover(worker);
        await this.desks.frontier.askApprovals();
        await this.desks.frontier.askPayments();
        await this.#answer(worker);
    }
    /** The previous holder may come back at any time, but not before its attempts are closed. */
    async #recover(worker: Worker): Promise<void> {
        const leases = this.journal.expired();
        for (const { workerId } of leases) this.#abandoned.add(workerId);
        try {
            for (const lease of leases)
                await this.#occupied(async () => this.#recoverLease(worker, lease));
        } finally {
            for (const { workerId } of leases) this.#abandoned.delete(workerId);
        }
    }
    /** Stopping takes effect at once. Answers wait for their turn. */
    #collect(): void {
        const { control, fence } = this.journal.runtime;
        for (const command of control.drain(this.journal.ref, fence))
            if (command.type === 'pause') this.#end({ type: 'pause' });
            else if (command.type === 'cancel') this.#end({ type: 'finish', reason: 'Cancelled' });
            else this.#answers.push(command);
    }
    /** One answer at a time, or two checks of the same request would contradict each other. */
    async #answer(worker: Worker): Promise<void> {
        if (this.#answering) return;
        this.#answering = true;
        try {
            while (!this.#ending) {
                const next = this.#answers.shift();
                if (!next) return;
                const { requestId, decision } = next;
                await this.#occupied(async () => this.answer(worker, requestId, decision));
            }
        } finally {
            this.#answering = false;
        }
    }
    async answer(worker: Worker, requestId: string, decision: Decision): Promise<void> {
        await this.desks.resolver.handle(worker.navigator, requestId, decision);
    }
    /** The holder stopped responding. Its late result will be refused by the lease epoch. */
    async #recoverLease(worker: Worker, abandoned: Abandoned): Promise<void> {
        const { taskKey, attempts } = abandoned;
        const reason = 'stale-lease';
        const change = attempts.find(({ effect }) => isMutation(effect));
        for (const attempt of attempts)
            if (attempt !== change)
                await this.journal.commit('AttemptFinished', [
                    {
                        type: 'failed',
                        settles: null,
                        attempt: { ...attempt, status: 'Unknown', reason },
                    },
                ]);
        if (change) {
            const path = change.from === null ? [] : this.journal.record.pathTo(change.from);
            const doubt = { attempt: change, reason, path: path ?? [], settles: { taskKey } };
            await this.desks.writes.settle(worker.navigator, doubt);
            return;
        }
        const settles = { taskKey, reason, outcome: 'requeued' } as const;
        await this.journal.commit('TaskSettled', [{ type: 'settled', settles }]);
    }
}
