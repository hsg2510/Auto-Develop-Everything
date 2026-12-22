import { describe, expect, it } from 'vitest';
import type { Lease } from '@ade/contracts';
import { LeaseBook } from './index.js';

const claim = (taskKey: string, workerId: string, ...resources: string[]) => ({
    taskKey,
    workerId,
    resources,
});
function granted(book: LeaseBook, taskKey: string, now: number, ...resources: string[]): Lease {
    const lease = book.grant(claim(taskKey, 'w1', ...resources), now);
    if (!lease) throw new Error('Expected a lease');
    return lease;
}

describe('LeaseBook', () => {
    it('admits one holder per task and per exclusive resource', () => {
        const book = new LeaseBook(10);
        const lease = granted(book, 't1', 0, 'record:1', 'record:1');
        expect(lease).toEqual({
            taskKey: 't1',
            workerId: 'w1',
            epoch: 1,
            grantedAt: 0,
            leaseUntil: 10,
            resources: ['record:1'],
        });
        expect(book.grant(claim('t1', 'w2'), 1)).toBeUndefined();
        expect(book.grant(claim('t2', 'w2', 'account', 'record:1'), 1)).toBeUndefined();
        expect(book.available('t2', ['record:1'])).toBe(false);
        expect(book.available('t2', ['record:2'])).toBe(true);
        expect(book.grant(claim('t2', 'w2', 'record:2'), 1)?.epoch).toBe(2);
        book.settle(lease, 2);
        expect(book.available('t2x', ['record:1'])).toBe(true);
        expect(book.active()).toHaveLength(1);
    });
    it('refuses a worker whose lease ran out, was replaced or was settled', () => {
        const book = new LeaseBook(10);
        const old = granted(book, 't1', 0);
        expect(book.current(old, 9)).toBe(true);
        expect(book.current(old, 10)).toBe(false);
        expect(() => book.renew(old, 10)).toThrow('Stale lease');
        expect(book.grant(claim('t1', 'w2'), 11)).toBeUndefined();
        expect(book.expire(11)).toEqual([old]);
        expect(book.expire(11)).toEqual([]);
        const next = granted(book, 't1', 11);
        expect(next.epoch).toBe(2);
        for (const lease of [old, { ...next, workerId: 'w9' }, { ...next, epoch: 9 }]) {
            expect(book.current(lease, 12)).toBe(false);
            expect(() => {
                book.settle(lease, 12);
            }).toThrow('Stale lease');
        }
        book.settle(next, 12);
        expect(() => {
            book.settle(next, 12);
        }).toThrow('Stale lease');
    });
    it('extends a renewed lease for older copies too and never shortens it', () => {
        const book = new LeaseBook(10);
        const first = granted(book, 't1', 0, 'r');
        const second = book.renew(first, 8);
        expect(second).toEqual({ ...first, leaseUntil: 18 });
        expect(book.current(first, 15)).toBe(true);
        expect(book.renew(first, 5).leaseUntil).toBe(18);
        expect(book.expire(17)).toEqual([]);
        expect(book.active()).toEqual([second]);
    });
    it('continues after the last generation of a restored run', () => {
        const book = new LeaseBook(10, 41);
        expect(granted(book, 't1', 0).epoch).toBe(42);
        expect(book.epoch).toBe(42);
        for (const [ttl, epoch] of [
            [0, 0],
            [1.5, 0],
            [10, -1],
        ] as const)
            expect(() => new LeaseBook(ttl, epoch)).toThrow(RangeError);
    });
    it('hands out nothing a caller could change', () => {
        const book = new LeaseBook(10);
        const resources = ['r'];
        const lease = book.grant({ taskKey: 't1', workerId: 'w1', resources }, 0);
        if (!lease) throw new Error('Expected a lease');
        resources.push('other');
        expect(Reflect.set(lease, 'leaseUntil', 99)).toBe(false);
        expect(Object.isFrozen(lease.resources)).toBe(true);
        const listed = book.active();
        Reflect.set(listed, 'length', 0);
        expect(book.active()).toEqual([lease]);
        expect(book.available('t2', ['other'])).toBe(true);
    });
});

// Deterministic generator, so that a failing interleaving can be repeated by its seed.
function random(seed: number): (limit: number) => number {
    let value = seed;
    return (limit) => {
        value = (Math.imul(value, 1_103_515_245) + 12_345) % 2_147_483_648;
        return Math.abs(value) % limit;
    };
}
it.each(Array.from({ length: 60 }, (_, seed) => seed + 1))(
    'keeps exclusivity and rising generations in interleaving %i',
    (seed) => {
        const pick = random(seed);
        const book = new LeaseBook(7);
        const held: Lease[] = [];
        const done = new Set<number>();
        let now = 0;
        let last = 0;
        for (let step = 0; step < 300; step++) {
            now += pick(3);
            const lease = held[pick(Math.max(1, held.length))];
            const operation = pick(5);
            if (operation < 2) {
                const next = book.grant(
                    claim(
                        't' + String(pick(4)),
                        'w' + String(pick(3)),
                        ...['r1', 'r2', 'r3'].filter(() => pick(3) === 0)
                    ),
                    now
                );
                if (next) {
                    expect(next.epoch).toBe(last + 1);
                    last = next.epoch;
                    held.push(next);
                }
            } else if (operation === 2) {
                for (const item of book.expire(now)) done.add(item.epoch);
            } else if (lease) {
                const valid = book.current(lease, now);
                if (done.has(lease.epoch)) expect(valid).toBe(false);
                const use = () => {
                    if (operation === 3) book.settle(lease, now);
                    else book.renew(lease, now);
                };
                if (valid) use();
                else expect(use).toThrow('Stale lease');
                if (valid && operation === 3) done.add(lease.epoch);
            }
            const active = book.active();
            const tasks = active.map((item) => item.taskKey);
            const resources = active.flatMap((item) => item.resources);
            expect(new Set(tasks).size).toBe(tasks.length);
            expect(new Set(resources).size).toBe(resources.length);
            expect(active.some((item) => done.has(item.epoch))).toBe(false);
        }
        expect(last).toBeGreaterThan(20);
    }
);
