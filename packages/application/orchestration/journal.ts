import {
    type Attempt,
    type Checkpoint,
    type Evidence,
    type Lease,
    type LedgerChange,
    type Observation,
    type Picture,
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
/** What was stored about one observation. */
export interface Captured {
    readonly evidence: readonly Evidence[];
    readonly picture?: Picture;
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
    // Tasks that sent a new record and have not found it yet. It will have to be removed as well.
    readonly #creating = new Set<string>();
    #written: number;
    #sinceCheckpoint = 0;
    #broken = false;
    #cleaning = false;
    #refused = false;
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
        if (this.#refused) return 'RateLimited';
        const { run, scheduler } = this.record;
        const more = claimed || scheduler.hasFreshWork() || scheduler.hasUnfollowedLinks();
        const limit = run.limit(this.now, more);
        return limit ?? (this.#cleaning || owed ? null : this.#beyond(this.#creating.size));
    }
    /** The limit that would leave too little for removing the records and that many more. */
    #beyond(more: number): StopReason | null {
        const { run } = this.record;
        const kept = this.record.cleanupReserve(more);
        if (kept === 0) return null;
        const { used, limits } = run.snapshot();
        if (used + kept >= limits.maxActions) return 'ActionLimit';
        return run.activeMs(this.now) + kept * 1000 >= limits.maxDurationMs ? 'TimeLimit' : null;
    }
    /** The service does not want more requests, so nothing else may be started. */
    refused(): void {
        this.#refused = true;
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
        this.#creating.delete(lease.taskKey);
        if (!this.leases.current(lease, this.now)) return;
        this.leases.settle(lease, this.now);
        this.runtime.store.release(this.ref, lease, this.runtime.fence);
    }

    /** Intent first: after this returns, a crash can no longer hide that the call may have happened. */
    reserve(attempt: Attempt, lease?: Lease): Attempt | undefined {
        const { store, fence, probe } = this.runtime;
        const { run } = this.record;
        if (lease) this.renew(lease);
        const creates = attempt.effect === 'create' && attempt.local !== true;
        const halted =
            this.stop(true, attempt.kind === 'reconcile') !== null ||
            (creates && this.#beyond(this.#creating.size + 1) !== null);
        if (halted || !run.reserve('action', this.now, true)) return undefined;
        const { serviceId, runId } = this.ref;
        const reserved: Attempt = { ...attempt, status: 'Reserved' };
        store.reserve(serviceId, runId, run.snapshot().seq, reserved, fence);
        this.record.writes.intend(attempt);
        if (lease) {
            this.#track(lease, { ...attempt, status: 'Dispatching' });
            if (creates) this.#creating.add(lease.taskKey);
        }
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
        // From now on the record itself is counted.
        if (lease && kind === 'ResourceChanged') this.#creating.delete(lease.taskKey);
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
            this.#creating.delete(taskKey);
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

    async capture(o: Observation, browser?: BrowserPort): Promise<Captured> {
        const { files, probe } = this.runtime;
        const common = { ...this.ref, capturedAt: this.now };
        const data = new TextEncoder().encode(JSON.stringify(o));
        const snapshot = await files.save({ ...common, kind: 'snapshot', data });
        const shot = browser && (await this.#photograph(browser));
        probe?.('evidence-saved');
        if (!shot) return { evidence: [snapshot] };
        return { evidence: [snapshot, shot.evidence], picture: shot.picture };
    }
    /** A capture explains a screen, but the run goes on without it. */
    async #photograph(browser: BrowserPort) {
        if (!this.record.scope.screenshots) return;
        try {
            const shot = await browser.screenshot();
            if (shot) {
                const { data, ...place } = shot;
                const common = { ...this.ref, capturedAt: this.now };
                const evidence = await this.runtime.files.save({
                    ...common,
                    kind: 'screenshot',
                    data,
                });
                return { evidence, picture: { ...place, evidenceId: evidence.id } };
            }
            this.record.warn('screenshot-omitted');
        } catch {
            this.record.warn('screenshot-unavailable');
        }
        return;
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
