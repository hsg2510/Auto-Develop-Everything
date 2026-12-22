import { afterEach, beforeEach, expect, it } from 'vitest';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Fence } from '@ade/ports';
import { SQLiteRunStoreAdapter } from './index.js';
import { contender } from './testing/processes.js';
import { attempt, lease, RunFactory } from './testing/views.js';

const run = new RunFactory();
const { ref } = run;
const first: Fence = { ownerId: 'first', epoch: 1 };
let root: string;
let db: SQLiteRunStoreAdapter;
const children: ChildProcess[] = [];

beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'ade-owner-'));
    db = new SQLiteRunStoreAdapter(root);
    db.commit(0, run.view(1), run.event(1), run.detail(1, first));
});
afterEach(async () => {
    for (const child of children.splice(0)) child.kill('SIGKILL');
    db.close();
    await rm(root, { recursive: true, force: true });
});

async function start(ownerId: string, mode?: string): Promise<ChildProcess> {
    const child = await contender(root, ownerId, mode);
    children.push(child);
    return child;
}

it('lets exactly one of several processes acquire an expired run', async () => {
    const names = ['a', 'b', 'c', 'd'];
    const processes = await Promise.all(names.map(async (name) => start(name)));
    for (let round = 1; round <= 5; round++) {
        const now = round * 100_000;
        const answers = processes.map(async (child) => {
            const [reply] = (await once(child, 'message')) as object[];
            return reply ?? {};
        });
        for (const child of processes) child.send(now);
        const replies = await Promise.all(answers);
        const winners = replies.filter((reply) => 'epoch' in reply);
        expect(winners).toEqual([{ epoch: round + 1 }]);
        expect(replies.filter((reply) => 'error' in reply)).toEqual(
            Array.from({ length: 3 }, () => ({ error: 'Run is already active' }))
        );
        expect(db.locate('trial')).toMatchObject({
            epoch: round + 1,
            owner: { id: names[replies.findIndex((reply) => 'epoch' in reply)] },
        });
    }
});

it('takes over from a process that was killed inside a transaction', async () => {
    db.relinquish(ref, first);
    const child = await start('victim', 'hang');
    expect(db.load('alpha', 'trial')).toEqual(run.view(1));
    child.kill('SIGKILL');
    await once(child, 'exit');
    const claim = { ownerId: 'rescuer', now: 1, leaseUntil: 9000 };
    expect(db.locate('trial')).toMatchObject({ owner: { id: 'victim', leaseUntil: 10_000 } });
    expect(() => db.acquire(ref, claim)).toThrow('Run is already active');
    expect(() => db.acquire(ref, { ...claim, evict: 'someone' })).toThrow('already active');
    const fence = db.acquire(ref, { ...claim, evict: 'victim' });
    expect(fence).toEqual({ ownerId: 'rescuer', epoch: 3 });
    expect(db.history(ref)).toMatchObject({ revision: 1, entries: [{ seq: 1 }] });
    expect(db.events('alpha', 'trial')).toEqual([run.event(1)]);
    // The request that the victim stored survives, its task lease does not.
    expect(db.drain(ref, fence)).toEqual([{ type: 'pause' }]);
    db.claim(ref, lease('task', 'w2', 2), fence);
});

it('refuses every write of a process that lost the run', () => {
    const task = lease('task', 'w1', 1);
    db.claim(ref, task, first);
    db.reserve('alpha', 'trial', 1, attempt('a'), first);
    const claim = { ownerId: 'second', now: 5000, leaseUntil: 6000 };
    expect(() => db.acquire(ref, claim)).toThrow('Run is already active');
    db.renew(ref, first, 5000);
    const second = db.acquire(ref, claim);
    expect(second).toEqual({ ownerId: 'second', epoch: 2 });
    const next = run.view(2);
    const writes: (() => void)[] = [
        () => {
            db.renew(ref, first, 9999);
        },
        () => {
            db.reserve('alpha', 'trial', 1, attempt('b', { workerId: 'w2' }), first);
        },
        () => {
            db.dispatching(ref, 'a', first);
        },
        () => {
            db.countAi(ref, 5, first);
        },
        () => {
            db.claim(ref, task, first);
        },
        () => {
            db.release(ref, task, first);
        },
        () => {
            db.drain(ref, first);
        },
        () => {
            db.commit(1, next, run.event(2), run.detail(2, first));
        },
        () => {
            db.commit(1, next, run.event(2), run.detail(2, { ...first, epoch: 2 }));
        },
        // Without a fence the owned run is out of reach as well.
        () => {
            db.commit(1, next, run.event(2));
        },
        () => {
            db.reserve('alpha', 'trial', 1, attempt('b', { workerId: 'w2' }));
        },
    ];
    for (const write of writes) expect(write).toThrow('Run ownership lost');
    db.relinquish(ref, first);
    expect(db.locate('trial')).toMatchObject({ owner: { id: 'second', leaseUntil: 6000 } });
    expect(db.load('alpha', 'trial')).toEqual(run.view(1));
    db.commit(1, next, run.event(2), run.detail(2, second));
    db.relinquish(ref, second);
    expect(db.locate('trial')).toMatchObject({ revision: 2, epoch: 2, owner: null });
    expect(() => {
        db.renew(ref, second, 1);
    }).toThrow('Run ownership lost');
    expect(db.acquire(ref, { ...claim, ownerId: 'third' }).epoch).toBe(3);
});

it('accepts a result only under the current task lease and frees the task when it settles', () => {
    const old = lease('task', 'w1', 1);
    const settled = {
        type: 'settled',
        settles: { taskKey: 'task', outcome: 'completed', reason: null },
    } as const;
    const commit = (seq: number, held: typeof old, change?: typeof settled): void => {
        const detail = run.detail(seq, first, ...(change ? [change] : []));
        db.commit(seq - 1, run.view(seq), run.event(seq), { ...detail, lease: held });
    };
    expect(() => {
        commit(2, old);
    }).toThrow('Stale lease');
    db.claim(ref, old, first);
    db.claim(ref, { ...old, leaseUntil: 150 }, first);
    expect(() => {
        db.claim(ref, lease('task', 'w2', 2, 149), first);
    }).toThrow('already leased');
    const current = lease('task', 'w2', 2, 150);
    db.claim(ref, current, first);
    expect(() => {
        commit(2, old, settled);
    }).toThrow('Stale lease');
    expect(() => {
        commit(2, { ...current, epoch: 1 }, settled);
    }).toThrow('Stale lease');
    db.release(ref, old, first);
    commit(2, current);
    commit(3, current, settled);
    expect(() => {
        commit(4, current);
    }).toThrow('Stale lease');
    db.claim(ref, lease('task', 'w1', 3, 151), first);
});

it('delivers each command once, in order, and finds the run of a request', () => {
    const other = new SQLiteRunStoreAdapter(root);
    try {
        other.submit(ref, { type: 'resolve', requestId: 'ask', decision: 'approve' }, 10);
        other.submit(ref, { type: 'cancel' }, 5);
        expect(() => {
            other.submit({ ...ref, runId: 'nope' }, { type: 'pause' }, 1);
        }).toThrow('Run not found');
        expect(db.drain(ref, first)).toEqual([
            { type: 'resolve', requestId: 'ask', decision: 'approve' },
            { type: 'cancel' },
        ]);
        expect(db.drain(ref, first)).toEqual([]);
        other.submit(ref, { type: 'pause' }, 11);
        expect(db.drain(ref, first)).toEqual([{ type: 'pause' }]);
    } finally {
        other.close();
    }
    const autonomy = run.autonomy({ interventions: [run.intervention('ask')] });
    db.commit(1, run.view(2, { autonomy }, 'Waiting'), run.event(2), run.detail(2, first));
    expect(db.locateRequest('ask')).toMatchObject({
        runId: 'trial',
        status: 'Waiting',
        revision: 2,
    });
    expect(() => db.locateRequest('unknown')).toThrow('Request not found');
    expect(() => db.locate('unknown')).toThrow('Run not found');
    const done = run.view(3, { autonomy }, 'Finished');
    db.commit(2, done, run.event(3), run.detail(3, first));
    expect(db.locate('trial').status).toBe('Finished');
    expect(() => {
        db.submit(ref, { type: 'pause' }, 1);
    }).toThrow('Run is finished');
    expect(() => db.acquire(ref, { ownerId: 'x', now: 1e9, leaseUntil: 2e9 })).toThrow(
        'Run is finished'
    );
});

it('reports ambiguous run ids and request ids that another run already uses', () => {
    const twin = new RunFactory('trial', 'bravo');
    db.commit(0, twin.view(1), twin.event(1), twin.detail(1, first));
    expect(() => db.locate('trial')).toThrow('Ambiguous run');
    const ask = (owner: RunFactory) => ({
        autonomy: owner.autonomy({ interventions: [owner.intervention('ask')] }),
    });
    db.commit(1, run.view(2, ask(run)), run.event(2), run.detail(2, first));
    expect(() => {
        db.commit(1, twin.view(2, ask(twin)), twin.event(2), twin.detail(2, first));
    }).toThrow('another run');
    expect(db.locateRequest('ask').serviceId).toBe('alpha');
});
