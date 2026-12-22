import {
    type Attempt,
    type Checkpoint,
    type Evidence,
    type Lease,
    type LedgerChange,
    type Observation,
    type RunEvent,
    type StopReason,
} from '@ade/contracts';
import { LeaseBook } from '@ade/exploration';
import type {
    ArtifactStore,
    BrowserPort,
    Clock,
    Fence,
    ModelProviderPort,
    RunControl,
    RunObserver,
    RunRef,
    RunStore,
    SessionPort,
} from '@ade/ports';
import { saveCheckpoint } from './checkpoint.js';
import type { RunRecord } from './record.js';
import type { Task } from './scheduler.js';

/** Boundaries at which a process can die with a different amount of work persisted. */
export type Boundary = 'reserved' | 'dispatching' | 'dispatched' | 'evidence-saved' | 'committed';
export interface Runtime {
    readonly clock: Clock;
    readonly store: RunStore;
    readonly control: RunControl;
    readonly files: ArtifactStore;
    readonly model: ModelProviderPort;
    readonly sessions: SessionPort;
    readonly browser: () => BrowserPort;
    readonly observers: readonly RunObserver[];
    readonly signal: AbortSignal;
    readonly fence: Fence;
    readonly leaseMs?: number | undefined;
    readonly probe?: ((at: Boundary, attempt?: Attempt) => void) | undefined;
}
export interface Work {
    readonly task: Task;
    readonly lease: Lease;
}
export class StaleLeaseError extends Error {
    constructor() {
        super('Stale lease');
        this.name = 'StaleLeaseError';
    }
}
const causes: Partial<Record<RunEvent['kind'], Checkpoint['cause']>> = {
    RunPaused: 'paused',
    RunWaiting: 'waiting',
    RunResumed: 'resumed',
    RunFinished: 'finished',
};
const CHECKPOINT_INTERVAL = 20;
// Each process generation hands out lease epochs above every earlier one.
const EPOCHS = 1_000_000;

/** Work whose claim ran out, with the attempts that its holder left open. */
export interface Abandoned {
    readonly taskKey: string;
    readonly workerId: string;
    readonly attempts: readonly Attempt[];
}

/** Turns results into one atomic commit: domain change, ledger entry, read model and event. */
export class RunJournal {
    readonly leases: LeaseBook;
    readonly ref: RunRef;
    // Attempts between reservation and result, by the task they work on.
    readonly #open = new Map<string, readonly Attempt[]>();
    #written: number;
    #sinceCheckpoint = 0;
    #broken = false;
    #cleaning = false;
    constructor(
        readonly record: RunRecord,
        readonly runtime: Runtime
    ) {
        const { serviceId, runId } = record.plan;
        this.ref = { serviceId, runId };
        this.leases = new LeaseBook(runtime.leaseMs ?? 60_000, runtime.fence.epoch * EPOCHS);
        this.#written = record.warnings().length;
    }
    get now(): number {
        return this.runtime.clock.now();
    }
    /** Exploration stops early enough to look up (`owed`) and remove the data it created. */
    stop(claimed = false, owed = false): StopReason | null {
        if (this.runtime.signal.aborted) return 'Cancelled';
        const { run, scheduler } = this.record;
        const limit = run.limit(this.now, claimed || scheduler.hasFreshWork());
        const kept = this.#cleaning || owed ? 0 : this.record.cleanupReserve();
        if (limit !== null || kept === 0) return limit;
        const { used, limits } = run.snapshot();
        if (used + kept >= limits.maxActions) return 'ActionLimit';
        return run.activeMs(this.now) + kept * 1000 >= limits.maxDurationMs ? 'TimeLimit' : null;
    }
    beginCleanup(): void {
        this.#cleaning = true;
    }

    claim(workerId: string, task: Task, resources: readonly string[]): Work | undefined {
        const lease = this.leases.grant({ taskKey: task.key, workerId, resources }, this.now);
        if (!lease) return undefined;
        this.runtime.store.claim(this.ref, lease, this.runtime.fence);
        return { task, lease };
    }
    /** Extends a claim before a step with its own timeout. A lost claim ends the work. */
    renew(lease: Lease): void {
        if (!this.leases.current(lease, this.now)) throw new StaleLeaseError();
        const renewed = this.leases.renew(lease, this.now);
        this.runtime.store.claim(this.ref, renewed, this.runtime.fence);
    }
    release(lease: Lease): void {
        if (!this.leases.current(lease, this.now)) return;
        this.leases.settle(lease, this.now);
        this.runtime.store.release(this.ref, lease, this.runtime.fence);
    }

    /** Intent first: after this returns, a crash can no longer hide that the call may have happened. */
    reserve(attempt: Attempt, lease?: Lease): Attempt | undefined {
        const { store, fence, probe } = this.runtime;
        const { run } = this.record;
        if (lease) this.renew(lease);
        const halted = this.stop(true, attempt.kind === 'reconcile') !== null;
        if (halted || !run.reserve('action', this.now, true)) return undefined;
        const { serviceId, runId } = this.ref;
        const reserved: Attempt = { ...attempt, status: 'Reserved' };
        store.reserve(serviceId, runId, run.snapshot().seq, reserved, fence);
        this.record.writes.intend(attempt);
        if (lease) this.#track(lease, { ...attempt, status: 'Dispatching' });
        probe?.('reserved', attempt);
        store.dispatching(this.ref, attempt.id, fence);
        probe?.('dispatching', attempt);
        return { ...attempt, status: 'Dispatching' };
    }

    /** Applies and stores synchronously, so concurrent workers never interleave inside a commit. */
    async commit(
        kind: RunEvent['kind'],
        changes: readonly LedgerChange[],
        lease?: Lease
    ): Promise<void> {
        // Nothing happened, for example when an open request already covers the same question.
        if (changes.length === 0) return;
        const { observers } = this.runtime;
        const event = this.#write(kind, changes, lease);
        const results = await Promise.allSettled(observers.map(async (o) => o.onEvent(event)));
        if (results.some((r) => r.status === 'rejected')) this.record.warn('observer-failed');
    }
    #write(kind: RunEvent['kind'], changes: readonly LedgerChange[], lease?: Lease): RunEvent {
        if (this.#broken) throw new Error('Run journal is unavailable');
        const { record } = this;
        const { store, fence, probe } = this.runtime;
        const at = this.now;
        const current = lease && this.leases.active().find((l) => l.taskKey === lease.taskKey);
        if (lease && !this.leases.current(lease, at)) throw new StaleLeaseError();
        // Memory may be ahead of the database from here on. Only a resume may continue then.
        this.#broken = true;
        for (const change of changes) record.apply(change, at);
        record.run.tick(at);
        const event = record.run.event(kind);
        const warnings = record.warnings().slice(this.#written);
        const usage = record.usage();
        const entry = { version: 1, seq: event.seq, at, usage, warnings, changes } as const;
        const checkpoint = this.#checkpoint(kind, at);
        store.commit(event.seq - 1, record.view(at), event, {
            entry,
            fence,
            ...(current ? { lease: current } : {}),
            ...(checkpoint ? { checkpoint } : {}),
        });
        this.#written += warnings.length;
        this.#broken = false;
        if (lease) this.#close(lease, changes);
        probe?.('committed');
        return event;
    }
    // A lookup runs while the change it looks for is still open, so a task can have both.
    #track({ taskKey }: Lease, attempt: Attempt): void {
        const open = this.#open.get(taskKey) ?? [];
        this.#open.set(taskKey, [...open, attempt]);
    }
    #close({ taskKey }: Lease, changes: readonly LedgerChange[]): void {
        const settled = new Set<string | undefined>();
        for (const change of changes)
            if (change.type === 'observed' || change.type === 'failed')
                settled.add(change.attempt?.id);
        const open = this.#open.get(taskKey) ?? [];
        this.#open.set(
            taskKey,
            open.filter(({ id }) => !settled.has(id))
        );
    }
    /** Claims whose worker stopped responding, with the attempts it may have left behind. */
    expired(): readonly Abandoned[] {
        return this.leases.expire(this.now).map((lease) => {
            const { taskKey, workerId } = lease;
            const attempts = this.#open.get(taskKey) ?? [];
            this.#open.delete(taskKey);
            this.runtime.store.release(this.ref, lease, this.runtime.fence);
            return { taskKey, workerId, attempts };
        });
    }
    #checkpoint(kind: RunEvent['kind'], at: number): Checkpoint | undefined {
        const cause = causes[kind];
        this.#sinceCheckpoint++;
        if (cause === undefined && this.#sinceCheckpoint < CHECKPOINT_INTERVAL) return undefined;
        this.#sinceCheckpoint = 0;
        return saveCheckpoint(this.record, cause ?? 'interval', at);
    }

    async capture(o: Observation, browser?: BrowserPort): Promise<readonly Evidence[]> {
        const { files, probe } = this.runtime;
        const common = { ...this.ref, capturedAt: this.now };
        const data = new TextEncoder().encode(JSON.stringify(o));
        const evidence = [await files.save({ ...common, kind: 'snapshot', data })];
        if (browser && this.record.scope.screenshots) {
            try {
                const image = await browser.screenshot();
                if (image)
                    evidence.push(await files.save({ ...common, kind: 'screenshot', data: image }));
                else this.record.warn('screenshot-omitted');
            } catch {
                this.record.warn('screenshot-unavailable');
            }
        }
        probe?.('evidence-saved');
        return evidence;
    }

    /** Keeps a claim alive during a call that enforces its own deadline. */
    async keep<T>(lease: Lease | undefined, call: () => Promise<T>): Promise<T> {
        if (!lease) return call();
        this.renew(lease);
        const period = (this.runtime.leaseMs ?? 60_000) / 3;
        const timer = setInterval(() => {
            try {
                this.renew(lease);
            } catch {
                // The next write reports what is wrong. Here nobody could catch it.
                clearInterval(timer);
            }
        }, period);
        try {
            return await call();
        } finally {
            clearInterval(timer);
        }
    }
}
