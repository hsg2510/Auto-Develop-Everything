import { describe, expect, it } from 'vitest';
import type { Limits, RunEvent, RunMemento, RunStatus } from '@ade/contracts';
import { ExplorationRun } from './index.js';

const limits: Limits = {
    maxActions: 10,
    maxAi: 3,
    maxDepth: 3,
    maxDurationMs: 100,
    stagnation: 5,
    workers: 2,
};
const expected = { runId: 'run', serviceId: 'svc', limits };
const start = () => new ExplorationRun('run', 'svc', limits, 1000);
const restore = (value: unknown) => ExplorationRun.restore(value, expected);
function reload(run: ExplorationRun): ExplorationRun {
    const text = JSON.stringify(run.snapshot());
    return restore(JSON.parse(text));
}

describe('active clock', () => {
    it('excludes pauses, user waits and process downtime from the time limit', () => {
        const run = start();
        run.pause(1040);
        expect(run.status).toBe('Paused');
        expect(run.activeMs(9000)).toBe(40);
        expect(run.limit(9000)).toBeNull();
        run.resume(9000);
        run.wait(9030);
        expect(run.activeMs(20_000)).toBe(70);
        run.resume(20_000);
        expect(run.limit(20_029)).toBeNull();
        expect(run.limit(20_030)).toBe('TimeLimit');
        expect(run.snapshot().lifecycle).toEqual({
            status: 'Running',
            activeMs: 70,
            activeSince: 20_000,
            resumes: 2,
        });
    });
    it('drops only the stretch since the last tick when a process dies', () => {
        const run = start();
        run.tick(1025);
        const saved = reload(run);
        expect(saved.status).toBe('Running');
        saved.resume(50_000);
        expect(saved.activeMs(50_010)).toBe(35);
        expect(saved.snapshot().lifecycle?.resumes).toBe(1);
    });
    it('counts each moment once however often it is folded', () => {
        const run = start();
        for (let now = 1001; now <= 1060; now++) run.tick(now);
        expect(run.activeMs(1060)).toBe(60);
        run.pause(1060);
        run.tick(5000);
        expect(run.usage().activeMs).toBe(60);
    });
    it('never loses counted time when the system clock steps back', () => {
        const run = start();
        run.tick(1050);
        expect(run.activeMs(1040)).toBe(50);
        run.tick(1040);
        expect(run.activeMs(1045)).toBe(55);
        for (const now of [999, Number.NaN, 1040.5])
            expect(() => run.activeMs(now)).toThrow('Invalid run clock');
    });
    it('closes the clock on finish, with or without a final reading', () => {
        const run = start();
        run.finish('Cancelled', 1030);
        expect(run.activeMs(9000)).toBe(30);
        const waiting = start();
        waiting.wait(1010);
        waiting.finish('Waiting', 8000);
        expect(waiting.usage().activeMs).toBe(10);
        const silent = start();
        silent.tick(1005);
        silent.finish('Failed');
        expect(silent.usage().activeMs).toBe(5);
    });
});

type Move = 'pause' | 'wait' | 'resume' | 'finish';
function move(run: ExplorationRun, name: Move, now = 1010): void {
    if (name === 'finish') run.finish('Cancelled', now);
    else run[name](now);
}
function inStatus(status: RunStatus): ExplorationRun {
    const run = start();
    if (status === 'Paused') run.pause(1005);
    if (status === 'Waiting') run.wait(1005);
    if (status === 'Finished') run.finish('Exhausted', 1005);
    return run;
}
describe('lifecycle transitions', () => {
    const allowed: Record<RunStatus, Partial<Record<Move, RunStatus>>> = {
        Running: { pause: 'Paused', wait: 'Waiting', resume: 'Running', finish: 'Finished' },
        Paused: { resume: 'Running', finish: 'Finished' },
        Waiting: { resume: 'Running', finish: 'Finished' },
        Finished: {},
    };
    const statuses = Object.keys(allowed) as RunStatus[];
    const moves = ['pause', 'wait', 'resume', 'finish'] as const;
    it.each(statuses.flatMap((from) => moves.map((name) => ({ from, name }))))(
        '$from · $name',
        ({ from, name }) => {
            const run = inStatus(from);
            const before = run.snapshot();
            const to = allowed[from][name];
            if (to === undefined) {
                expect(() => {
                    move(run, name);
                }).toThrow('Invalid run transition');
                expect(run.snapshot()).toBe(before);
                return;
            }
            move(run, name);
            expect(run.status).toBe(to);
            expect(reload(run).snapshot()).toEqual(run.snapshot());
        }
    );
    it('spends budget only while running', () => {
        for (const status of ['Paused', 'Waiting', 'Finished'] as const) {
            const run = inStatus(status);
            expect(run.reserve('action', 1010)).toBe(false);
            expect(run.reserve('ai', 1010, true)).toBe(false);
            expect(run.usage()).toMatchObject({ used: 0, aiCalls: 0 });
        }
        const run = inStatus('Paused');
        run.resume(1010);
        expect(run.reserve('action', 1010)).toBe(true);
    });
});

describe('events', () => {
    const work = ['ObservationRecorded', 'AttemptFinished', 'TaskSettled'] as const;
    const control = [
        'SessionChanged',
        'InterventionChanged',
        'ResourceChanged',
        'PlanChanged',
        'PolicyAmended',
        'RecoveryRecorded',
    ] as const;
    const accepted: Record<RunStatus, readonly RunEvent['kind'][]> = {
        Running: ['RunStarted', ...work, ...control],
        Paused: ['RunPaused', ...control],
        Waiting: ['RunWaiting', ...control],
        Finished: ['RunFinished'],
    };
    const kinds = [
        ...new Set([...Object.values(accepted).flat(), 'RunResumed' as const]),
    ] satisfies RunEvent['kind'][];
    it.each(Object.keys(accepted) as RunStatus[])('accepts only kinds that fit %s', (status) => {
        for (const kind of kinds) {
            const run = inStatus(status);
            if (accepted[status].includes(kind)) expect(run.event(kind).seq).toBe(1);
            else {
                expect(() => run.event(kind)).toThrow();
                expect(run.snapshot().seq).toBe(0);
            }
        }
    });
    it('starts once, and reports a resumption only after one happened', () => {
        const run = start();
        run.event('RunStarted');
        expect(() => run.event('RunStarted')).toThrow();
        run.pause(1001);
        run.event('RunPaused');
        run.resume(2000);
        expect(run.event('RunResumed').seq).toBe(3);
        run.finish('Exhausted', 2001);
        run.event('RunFinished');
        for (const kind of kinds) expect(() => run.event(kind)).toThrow();
    });
});

describe('ledger replay', () => {
    it('reaches the counters and clock of the live run from any earlier checkpoint', () => {
        const run = start();
        const saved: RunMemento[] = [run.snapshot()];
        const log: { at: number; usage: ReturnType<ExplorationRun['usage']> }[] = [];
        for (const at of [1007, 1019, 1040, 1041]) {
            run.reserve('action', at);
            run.reserve('ai', at);
            run.progress(at % 2);
            run.tick(at);
            run.event('ObservationRecorded');
            log.push({ at, usage: run.usage() });
            saved.push(run.snapshot());
        }
        for (const [index, memento] of saved.entries()) {
            const copy = restore(memento);
            for (const { at, usage } of log.slice(index)) {
                copy.recover(usage);
                copy.tick(at);
                copy.event('ObservationRecorded');
            }
            expect(copy.snapshot()).toEqual(run.snapshot());
        }
    });
    it('gives the same total when a stop is applied before or after its usage', () => {
        const live = start();
        live.tick(1010);
        const checkpoint = live.snapshot();
        live.tick(1020);
        live.pause(1030);
        const before = restore(checkpoint);
        before.recover(live.usage());
        before.pause(1030);
        const after = restore(checkpoint);
        after.pause(1030);
        after.recover(live.usage());
        expect(before.snapshot()).toEqual(live.snapshot());
        expect(after.snapshot()).toEqual(live.snapshot());
    });
    it('refuses to refund spent budget or to exceed it', () => {
        const run = start();
        run.recover({ used: 4, aiCalls: 2, stagnant: 3, activeMs: 20 });
        run.recover({ used: 4, aiCalls: 2, stagnant: 0, activeMs: 10 });
        expect(run.usage()).toEqual({ used: 4, aiCalls: 2, stagnant: 0, activeMs: 20 });
        const usage = run.usage();
        for (const change of [{ used: 3 }, { aiCalls: 1 }, { used: 11 }, { aiCalls: 4 }]) {
            expect(() => {
                run.recover({ ...usage, ...change });
            }).toThrow();
            expect(run.usage()).toEqual(usage);
        }
    });
});

describe('restoring a memento', () => {
    const running = start().snapshot();
    const lifecycle = { status: 'Running', activeMs: 0, activeSince: 1000, resumes: 0 };
    it.each([
        { ...lifecycle, status: 'Finished', activeSince: null },
        { ...lifecycle, status: 'Paused' },
        { ...lifecycle, status: 'Waiting' },
        { ...lifecycle, activeSince: null },
        { ...lifecycle, activeSince: 999 },
        { ...lifecycle, activeMs: -1 },
        { ...lifecycle, status: 'Unknown' },
    ])('rejects the inconsistent lifecycle %o', (value) => {
        expect(() => restore({ ...running, lifecycle: value })).toThrow();
    });
    it('rejects a stop reason on an unfinished lifecycle', () => {
        expect(() => restore({ ...running, stopReason: 'Exhausted' })).toThrow();
    });
    it('reads the final state of a Phase 1 run without inventing a lifecycle', () => {
        const { lifecycle: _lifecycle, ...old } = running;
        expect(() => restore(old)).toThrow('Legacy run cannot be resumed');
        const saved = { ...old, seq: 9, used: 4, stopReason: 'Stalled' };
        const run = restore(saved);
        expect(run.snapshot()).toEqual(saved);
        expect(run.status).toBe('Finished');
        expect(run.limit(5000)).toBe('Stalled');
        expect(run.usage()).toMatchObject({ used: 4, activeMs: 0 });
        expect(() => {
            run.resume(5000);
        }).toThrow('Invalid run transition');
        expect(() => run.event('RunFinished')).toThrow();
        expect('lifecycle' in run.snapshot()).toBe(false);
    });
});
