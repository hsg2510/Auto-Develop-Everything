import { describe, expect, it } from 'vitest';
import type { InterventionRecord, InterventionStatus } from '@ade/contracts';
import { Intervention, InterventionQueue, type InterventionInput } from './index.js';

function input(patch: Partial<InterventionInput> = {}): InterventionInput {
    return {
        id: 'req-1',
        serviceId: 'svc',
        runId: 'run',
        key: 'svc/sandbox/primary/session:member',
        kind: 'LoginRequired',
        reason: 'The page asks for a login',
        guide: 'Sign in in the dedicated window',
        condition: {
            type: 'session',
            role: 'member',
            account: 'primary',
            loginUrl: 'https://app.test/login',
        },
        recheck: 'Open the protected page again',
        affected: [{ stateId: 's1', actionId: 'a1' }],
        ...patch,
    };
}
type Move = 'submit' | 'recheck' | 'resolve' | 'reject' | 'defer' | 'cancel' | 'reopen';
const moves: readonly Move[] = [
    'submit',
    'recheck',
    'resolve',
    'reject',
    'defer',
    'cancel',
    'reopen',
];
function move(item: Intervention, name: Move, now = 5): void {
    if (name === 'recheck') item.recheck(now);
    else item[name](now, 'note ' + name);
}
const route: Record<InterventionStatus, readonly Move[]> = {
    Waiting: [],
    Submitted: ['submit'],
    Rechecking: ['submit', 'recheck'],
    Resolved: ['submit', 'recheck', 'resolve'],
    Deferred: ['defer'],
    Cancelled: ['cancel'],
};
function reach(status: InterventionStatus): Intervention {
    const item = Intervention.request(input(), 1);
    for (const name of route[status]) move(item, name, 2);
    return item;
}

describe('Intervention', () => {
    const allowed: Record<InterventionStatus, Partial<Record<Move, InterventionStatus>>> = {
        Waiting: {
            submit: 'Submitted',
            recheck: 'Rechecking',
            defer: 'Deferred',
            cancel: 'Cancelled',
        },
        Submitted: { recheck: 'Rechecking', defer: 'Deferred', cancel: 'Cancelled' },
        Rechecking: { resolve: 'Resolved', reject: 'Waiting', cancel: 'Cancelled' },
        Deferred: { submit: 'Submitted', recheck: 'Rechecking', cancel: 'Cancelled' },
        Resolved: { reopen: 'Waiting' },
        Cancelled: {},
    };
    const statuses = Object.keys(allowed) as InterventionStatus[];
    it.each(statuses.flatMap((from) => moves.map((name) => ({ from, name }))))(
        '$from · $name',
        ({ from, name }) => {
            const item = reach(from);
            const before = item.snapshot();
            const to = allowed[from][name];
            if (to === undefined) {
                expect(() => {
                    move(item, name);
                }).toThrow('Invalid request transition');
                expect(item.snapshot()).toBe(before);
                return;
            }
            move(item, name);
            expect(item.snapshot()).toMatchObject({ status: to, updatedAt: 5, createdAt: 1 });
            expect(item.snapshot().history).toHaveLength(before.history.length + 1);
            expect(Intervention.restore(item.snapshot()).snapshot()).toEqual(item.snapshot());
        }
    );
    it('records who acted and never resolves on the word of the user', () => {
        const item = Intervention.request(input(), 1);
        item.submit(2, 'I signed in');
        expect(() => {
            item.resolve(3, 'the user said so');
        }).toThrow();
        item.recheck(3);
        item.reject(4, 'still asks for a login');
        expect(item.open).toBe(true);
        item.submit(5, 'again');
        item.recheck(6);
        expect(() => {
            item.resolve(7, ' ');
        }).toThrow('basis');
        item.resolve(7, 'protected page is visible');
        expect(item.open).toBe(false);
        expect(item.snapshot().history.map((h) => [h.actor, h.to])).toEqual([
            ['agent', 'Waiting'],
            ['user', 'Submitted'],
            ['verifier', 'Rechecking'],
            ['verifier', 'Waiting'],
            ['user', 'Submitted'],
            ['verifier', 'Rechecking'],
            ['verifier', 'Resolved'],
        ]);
    });
    it('has no path of user moves that ends in Resolved', () => {
        const pending = [[]] as Move[][];
        const user = ['submit', 'defer', 'cancel'] as const;
        for (const path of pending) {
            const item = Intervention.request(input(), 1);
            try {
                for (const name of path) move(item, name);
            } catch {
                continue;
            }
            expect(item.snapshot().status).not.toBe('Resolved');
            if (path.length < 5) pending.push(...user.map((name) => [...path, name]));
        }
        expect(pending.length).toBeGreaterThan(10);
    });
    it('rejects a stored record whose history does not explain its status', () => {
        const saved = reach('Resolved').snapshot();
        const claim = { at: 2, from: 'Waiting', to: 'Resolved', actor: 'user', note: '' } as const;
        const [raised, submitted] = saved.history;
        if (!raised || !submitted) throw new Error('Missing history');
        for (const change of [
            { status: 'Waiting' },
            { history: [] },
            { history: [raised, claim] },
            { history: [raised, { ...submitted, actor: 'verifier' }], status: 'Submitted' },
            { history: saved.history.slice(1) },
            { createdAt: 0 },
            { extra: true },
        ])
            expect(() => Intervention.restore({ ...saved, ...change })).toThrow();
    });
    it('shares no mutable data with the caller', () => {
        const affected = [{ stateId: 's1', actionId: 'a1' }];
        const source = input({ affected });
        const item = Intervention.request(source, 1);
        affected.push({ stateId: 's9', actionId: 'a9' });
        expect(item.snapshot().affected).toHaveLength(1);
        expect(Object.isFrozen(source.condition)).toBe(false);
        const { history, condition } = item.snapshot();
        expect(Object.isFrozen(history[0])).toBe(true);
        expect(Object.isFrozen(condition)).toBe(true);
        expect(Reflect.set(condition, 'role', 'admin')).toBe(false);
    });
});

describe('InterventionQueue', () => {
    it('asks once per condition and collects every blocked path', () => {
        const queue = new InterventionQueue();
        const first = queue.raise(input(), 1);
        expect(first.created).toBe(true);
        const second = { stateId: 's2', actionId: 'a1' };
        const again = queue.raise(
            input({ id: 'req-2', affected: [second, { stateId: 's1', actionId: 'a1' }] }),
            2
        );
        expect(again.created).toBe(false);
        expect(again.record).toMatchObject({ id: 'req-1', updatedAt: 2 });
        expect(again.record.affected).toEqual([{ stateId: 's1', actionId: 'a1' }, second]);
        expect(queue.raise(input({ id: 'req-3', affected: [second] }), 9).record).toBe(
            again.record
        );
        const other = queue.raise(input({ id: 'req-4', key: 'other' }), 3);
        expect(other.created).toBe(true);
        expect(queue.open()).toHaveLength(2);
        expect(() => queue.raise(input({ key: 'third' }), 3)).toThrow('Duplicate request');
        expect(() => queue.get('req-2')).toThrow('Unknown request');
    });
    it('keeps a declined request closed but asks again when a solved one breaks', () => {
        const queue = new InterventionQueue();
        queue.raise(input(), 1);
        queue.get('req-1').cancel(2, 'not now');
        const declined = queue.raise(input({ affected: [{ stateId: 's5', actionId: 'a5' }] }), 3);
        expect(declined.created).toBe(false);
        expect(declined.record.status).toBe('Cancelled');
        expect(declined.record.affected).toHaveLength(2);
        expect(queue.open()).toEqual([]);
        const solved = queue.raise(input({ id: 'req-2', key: 'b' }), 1).record.id;
        for (const name of ['submit', 'recheck', 'resolve'] as const) move(queue.get(solved), name);
        const expired = queue.raise(input({ id: 'req-9', key: 'b', reason: 'Expired' }), 8);
        expect(expired.created).toBe(true);
        expect(expired.record).toMatchObject({ id: 'req-2', status: 'Waiting' });
        expect(expired.record.history.at(-1)).toMatchObject({ actor: 'agent', note: 'Expired' });
    });
    it('leaves a deferred request deferred and still lists it', () => {
        const queue = new InterventionQueue();
        queue.raise(input(), 1);
        queue.get('req-1').defer(2, 'later');
        expect(queue.raise(input(), 3)).toMatchObject({
            created: false,
            record: { status: 'Deferred' },
        });
        expect(queue.open()).toHaveLength(1);
    });
    it('rebuilds the same queue from records and keeps the instance a caller holds', () => {
        const queue = new InterventionQueue();
        const log: InterventionRecord[] = [queue.raise(input(), 1).record];
        const item = queue.get('req-1');
        item.submit(2, 'done');
        log.push(item.snapshot());
        queue.put(item.snapshot());
        expect(queue.get('req-1')).toBe(item);
        item.recheck(3);
        log.push(item.snapshot(), queue.raise(input({ id: 'x', key: 'second' }), 4).record);
        const copy = new InterventionQueue();
        for (const record of log) copy.put(structuredClone(record));
        expect(copy.snapshot()).toEqual(queue.snapshot());
        expect(copy.raise(input({ id: 'y' }), 5).created).toBe(false);
        const [record] = log;
        if (!record) throw new Error('Missing record');
        expect(() => {
            copy.put({ ...record, id: 'req-7' });
        }).toThrow('Duplicate request');
        expect(() => {
            copy.put({ ...record, key: 'renamed' });
        }).toThrow('Duplicate request');
    });
});
