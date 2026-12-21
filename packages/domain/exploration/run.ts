import {
    eventSchema,
    runSchema,
    stopSchema,
    type Limits,
    type RunEvent,
    type RunMemento,
    type StopReason,
} from '@ade/contracts';

type RunIdentity = Pick<RunMemento, 'runId' | 'serviceId' | 'limits'>;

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
        });
    }

    static restore(value: unknown, expected: RunIdentity): ExplorationRun {
        const saved = runSchema.parse(value);
        validateCheckpoint(saved, expected);
        const run = new ExplorationRun(saved.runId, saved.serviceId, saved.limits, saved.startedAt);
        run.#state = saved;
        run.#finishedEvent = saved.stopReason !== null;
        return run;
    }

    snapshot(): RunMemento {
        return this.#state;
    }

    limit(now: number, hasFreshWork = false): StopReason | null {
        const { stopReason, startedAt, used, stagnant, limits } = this.#state;
        if (stopReason !== null) return stopReason;
        if (!Number.isFinite(now) || now < startedAt) throw new RangeError('Invalid run clock');
        if (now - startedAt >= limits.maxDurationMs) return 'TimeLimit';
        if (used >= limits.maxActions) return 'ActionLimit';
        if (!hasFreshWork && limits.stagnation > 0 && stagnant >= limits.stagnation)
            return 'Stalled';
        return null;
    }

    reserve(kind: 'action' | 'ai', now: number, hasFreshWork = false): boolean {
        if (this.limit(now, hasFreshWork) !== null) return false;
        const { aiCalls, limits, used } = this.#state;
        if (kind === 'ai' && aiCalls >= limits.maxAi) return false;
        const change = kind === 'ai' ? { aiCalls: aiCalls + 1 } : { used: used + 1 };
        this.#state = Object.freeze({ ...this.#state, ...change });
        return true;
    }

    progress(newFeatures: number): void {
        this.#assertActive();
        if (!Number.isSafeInteger(newFeatures) || newFeatures < 0)
            throw new RangeError('Invalid number of discoveries');
        const stagnant = newFeatures > 0 ? 0 : this.#state.stagnant + 1;
        this.#state = Object.freeze({ ...this.#state, stagnant });
    }

    finish(reason: StopReason): void {
        this.#assertActive();
        this.#state = Object.freeze({ ...this.#state, stopReason: stopSchema.parse(reason) });
    }

    event(kind: RunEvent['kind']): RunEvent {
        const { runId, serviceId, stopReason } = this.#state;
        if (this.#finishedEvent || (kind === 'RunFinished') !== (stopReason !== null))
            throw new Error('Event does not match run lifecycle');
        const seq = this.#state.seq + 1;
        const event = eventSchema.parse({
            id: `${runId}_${String(seq)}`,
            seq,
            runId,
            serviceId,
            kind,
        });
        this.#state = Object.freeze({ ...this.#state, seq });
        this.#finishedEvent = kind === 'RunFinished';
        return event;
    }

    #assertActive(): void {
        if (this.#state.stopReason !== null) throw new Error('Run is already finished');
    }
}
