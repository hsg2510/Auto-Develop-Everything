import {
    UNLIMITED,
    eventSchema,
    runSchema,
    stopSchema,
    usageSchema,
    type Lifecycle,
    type Limits,
    type RunEvent,
    type RunMemento,
    type RunStatus,
    type StopReason,
    type Usage,
} from '@ade/contracts';

type RunIdentity = Pick<RunMemento, 'runId' | 'serviceId' | 'limits'>;

const legacy: Lifecycle = Object.freeze({
    status: 'Finished',
    activeMs: 0,
    activeSince: null,
    resumes: 0,
});

function validateCheckpoint(saved: RunMemento, expected: RunIdentity): void {
    const { runId, serviceId, limits } = expected;
    if (saved.runId !== runId || saved.serviceId !== serviceId)
        throw new Error('Checkpoint belongs to a different run');
    const keys = Object.keys(saved.limits) as (keyof Limits)[];
    if (keys.some((key) => limits[key] !== saved.limits[key]))
        throw new Error('Checkpoint budget changed');
    if (saved.used > limits.maxActions || saved.aiCalls > limits.maxAi)
        throw new Error('Checkpoint exceeds budget');
}

function validateLifecycle({ lifecycle, stopReason, startedAt }: RunMemento): void {
    if (lifecycle === undefined) {
        if (stopReason === null) throw new Error('Legacy run cannot be resumed');
        return;
    }
    const { status, activeSince } = lifecycle;
    if (
        (status === 'Finished') !== (stopReason !== null) ||
        (status === 'Running') !== (activeSince !== null) ||
        (activeSince !== null && activeSince < startedAt)
    )
        throw new Error('Inconsistent run lifecycle');
}

const unfinished: readonly RunStatus[] = ['Running', 'Paused', 'Waiting'];
const reportable: Readonly<Record<RunEvent['kind'], readonly RunStatus[]>> = {
    RunStarted: ['Running'],
    RunResumed: ['Running'],
    ObservationRecorded: ['Running'],
    AttemptFinished: ['Running'],
    TaskSettled: ['Running'],
    RunPaused: ['Paused'],
    RunWaiting: ['Waiting'],
    RunFinished: ['Finished'],
    // Another process may answer requests or prepare a recovery while no worker is running.
    SessionChanged: unfinished,
    InterventionChanged: unfinished,
    ResourceChanged: unfinished,
    PlanChanged: unfinished,
    PolicyAmended: unfinished,
    RecoveryRecorded: unfinished,
};
function belongs(kind: RunEvent['kind'], { status, resumes }: Lifecycle, seq: number): boolean {
    if (kind === 'RunStarted' && seq > 0) return false;
    if (kind === 'RunResumed' && resumes === 0) return false;
    return reportable[kind].includes(status);
}

/** All counters are scoped to the whole run, including replay and restoration attempts. */
export class ExplorationRun {
    #state: RunMemento;
    #finishedEvent = false;

    constructor(runId: string, serviceId: string, limits: Limits, startedAt: number) {
        this.#state = runSchema.parse({
            version: 1,
            runId,
            serviceId,
            seq: 0,
            used: 0,
            aiCalls: 0,
            stagnant: 0,
            limits,
            startedAt,
            stopReason: null,
            lifecycle: { status: 'Running', activeMs: 0, activeSince: startedAt, resumes: 0 },
        });
    }

    static restore(value: unknown, expected: RunIdentity): ExplorationRun {
        const saved = runSchema.parse(value);
        validateCheckpoint(saved, expected);
        validateLifecycle(saved);
        const run = new ExplorationRun(saved.runId, saved.serviceId, saved.limits, saved.startedAt);
        run.#state = saved;
        run.#finishedEvent = saved.stopReason !== null;
        return run;
    }

    snapshot(): RunMemento {
        return this.#state;
    }

    get status(): RunStatus {
        return this.#lifecycle.status;
    }

    /** Neither time nor attempts end this run, so no part of them can be set aside either. */
    get unlimited(): boolean {
        const { maxActions, maxDurationMs } = this.#state.limits;
        return maxActions === UNLIMITED && maxDurationMs === UNLIMITED;
    }

    get #lifecycle(): Lifecycle {
        return this.#state.lifecycle ?? legacy;
    }

    activeMs(now: number): number {
        const { activeMs, activeSince } = this.#lifecycle;
        if (activeSince === null) return activeMs;
        this.#checkClock(now);
        // The system clock may step back between two readings. Counted time never shrinks.
        return activeMs + Math.max(0, now - activeSince);
    }

    limit(now: number, hasFreshWork = false): StopReason | null {
        const { stopReason, used, stagnant, limits } = this.#state;
        if (stopReason !== null) return stopReason;
        if (this.activeMs(now) >= limits.maxDurationMs) return 'TimeLimit';
        if (used >= limits.maxActions) return 'ActionLimit';
        if (!hasFreshWork && limits.stagnation > 0 && stagnant >= limits.stagnation)
            return 'Stalled';
        return null;
    }

    reserve(kind: 'action' | 'ai', now: number, hasFreshWork = false): boolean {
        if (this.status !== 'Running' || this.limit(now, hasFreshWork) !== null) return false;
        const { aiCalls, limits, used } = this.#state;
        if (kind === 'ai' && aiCalls >= limits.maxAi) return false;
        this.#change(kind === 'ai' ? { aiCalls: aiCalls + 1 } : { used: used + 1 });
        return true;
    }

    progress(newFeatures: number): void {
        if (this.status === 'Finished') throw new Error('Run is already finished');
        if (!Number.isSafeInteger(newFeatures) || newFeatures < 0)
            throw new RangeError('Invalid number of discoveries');
        this.#change({ stagnant: newFeatures > 0 ? 0 : this.#state.stagnant + 1 });
    }

    /** Folds the elapsed stretch into the total, so a crash loses at most the time since then. */
    tick(now: number): void {
        if (this.status !== 'Running') return;
        this.#checkClock(now);
        this.#clock({ activeMs: this.activeMs(now), activeSince: now });
    }

    pause(now: number): void {
        this.#stop('Paused', now);
    }

    wait(now: number): void {
        this.#stop('Waiting', now);
    }

    /** From Running the previous process died: the time since its last tick is not counted. */
    resume(now: number): void {
        if (this.status === 'Finished') throw new Error('Invalid run transition');
        this.#checkClock(now);
        const resumes = this.#lifecycle.resumes + 1;
        this.#clock({ status: 'Running', activeSince: now, resumes });
    }

    finish(reason: StopReason, now?: number): void {
        if (this.status === 'Finished') throw new Error('Invalid run transition');
        const stopReason = stopSchema.parse(reason);
        const activeMs = now === undefined ? this.#lifecycle.activeMs : this.activeMs(now);
        this.#clock({ status: 'Finished', activeMs, activeSince: null });
        this.#change({ stopReason });
    }

    usage(): Usage {
        const { used, aiCalls, stagnant } = this.#state;
        return Object.freeze({ used, aiCalls, stagnant, activeMs: this.#lifecycle.activeMs });
    }

    /** Adopts the counters of a replayed commit. Spent budget is never refunded. */
    recover(usage: Usage): void {
        const { used, aiCalls, stagnant, activeMs } = usageSchema.parse(usage);
        const { limits } = this.#state;
        if (used < this.#state.used || aiCalls < this.#state.aiCalls)
            throw new Error('Ledger usage decreased');
        if (used > limits.maxActions || aiCalls > limits.maxAi)
            throw new Error('Ledger usage exceeds budget');
        this.#change({ used, aiCalls, stagnant });
        const { activeMs: counted, activeSince } = this.#lifecycle;
        const gained = Math.max(0, activeMs - counted);
        // The recorded total already covers this part of the stretch. Do not count it again.
        this.#clock({
            activeMs: counted + gained,
            activeSince: activeSince === null ? null : activeSince + gained,
        });
    }

    event(kind: RunEvent['kind']): RunEvent {
        const { runId, serviceId } = this.#state;
        if (this.#finishedEvent || !belongs(kind, this.#lifecycle, this.#state.seq))
            throw new Error('Event does not match run lifecycle');
        const seq = this.#state.seq + 1;
        const event = eventSchema.parse({
            id: `${runId}_${String(seq)}`,
            seq,
            runId,
            serviceId,
            kind,
        });
        this.#change({ seq });
        this.#finishedEvent = kind === 'RunFinished';
        return event;
    }

    #stop(status: 'Paused' | 'Waiting', now: number): void {
        if (this.status !== 'Running') throw new Error('Invalid run transition');
        this.#clock({ status, activeMs: this.activeMs(now), activeSince: null });
    }

    #checkClock(now: number): void {
        if (!Number.isSafeInteger(now) || now < this.#state.startedAt)
            throw new RangeError('Invalid run clock');
    }

    #clock(change: Partial<Lifecycle>): void {
        if (this.#state.lifecycle === undefined) return;
        this.#change({ lifecycle: Object.freeze({ ...this.#state.lifecycle, ...change }) });
    }

    #change(change: Partial<RunMemento>): void {
        this.#state = Object.freeze({ ...this.#state, ...change });
    }
}
