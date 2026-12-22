import { describe, expect, it } from 'vitest';
import type { PlanRecord } from '@ade/contracts';
import { PlanBook } from './index.js';

const plan: PlanRecord = {
    id: 'p',
    goal: '작업 추가',
    origin: 'rule',
    role: 'member',
    requires: [],
    steps: ['title', 'save'].map((actionId, i) => ({
        actionId,
        stateId: i === 0 ? 's' : null,
        name: actionId,
        effect: 'input' as const,
        expect: '',
    })),
    status: 'Planned',
    cursor: 0,
    reason: null,
};

type Step = (book: PlanBook) => PlanRecord;
const start: Step = (book) => book.start('p');
const advance: Step = (book) => book.advance('p');
const complete: Step = (book) => book.complete('p');
const block: Step = (book) => book.block('p', 'data missing');
const abandon: Step = (book) => book.abandon('p', 'screen changed');

describe('plan book', () => {
    it('adds only new plans and hands out frozen records', () => {
        const book = new PlanBook();
        const [added] = book.add([plan, plan]);
        expect(book.snapshot()).toEqual([plan]);
        expect(added).not.toBe(plan);
        expect(Object.isFrozen(added?.steps) && Object.isFrozen(added?.steps[0])).toBe(true);
        expect(
            book.add([
                { ...plan, goal: 'other' },
                { ...plan, id: 'q' },
            ])
        ).toEqual([{ ...plan, id: 'q' }]);
        expect(book.planned().map(({ id }) => id)).toEqual(['p', 'q']);
        expect(() => book.get('missing')).toThrow('Unknown plan');
    });
    it.each<[string, Step[], PlanRecord['status'], number, string | null]>([
        ['running', [start], 'Running', 0, null],
        ['halfway', [start, advance], 'Running', 1, null],
        ['completed after every step', [start, advance, advance, complete], 'Completed', 2, null],
        ['completed with the last step', [start, advance, complete], 'Completed', 2, null],
        ['blocked before the start', [block], 'Blocked', 0, 'data missing'],
        ['blocked halfway', [start, advance, block], 'Blocked', 1, 'data missing'],
        ['continued where it stopped', [start, advance, block, start], 'Running', 1, null],
        ['abandoned', [abandon], 'Abandoned', 0, 'screen changed'],
        ['abandoned while blocked', [block, abandon], 'Abandoned', 0, 'screen changed'],
    ])('can be %s', (_, steps, status, cursor, reason) => {
        const book = new PlanBook();
        book.add([plan]);
        for (const step of steps) expect(step(book)).toBe(book.get('p'));
        expect(book.get('p')).toMatchObject({ status, cursor, reason });
        expect(book.planned()).toEqual([]);
    });
    it.each<[string, Step[]]>([
        ['advance before the start', [advance]],
        ['complete before the start', [complete]],
        ['start twice', [start, start]],
        ['complete with steps left', [start, complete]],
        ['advance past the end', [start, advance, advance, advance]],
        ['advance while blocked', [block, advance]],
        ['restart when completed', [start, advance, complete, start]],
        ['block when completed', [start, advance, complete, block]],
        ['restart when abandoned', [abandon, start]],
        ['block when abandoned', [abandon, block]],
        ['stop without a reason', [start, (book) => book.block('p', ' ')]],
    ])('cannot %s', (_, steps) => {
        const book = new PlanBook();
        book.add([plan]);
        for (const step of steps.slice(0, -1)) step(book);
        const before = book.get('p');
        expect(() => steps.at(-1)!(book)).toThrow();
        expect(book.get('p')).toBe(before);
    });
    it('accepts only unstarted plans with steps, but restores any stored state', () => {
        const book = new PlanBook();
        expect(() => book.add([{ ...plan, status: 'Running' }])).toThrow('unstarted');
        expect(() => book.add([{ ...plan, steps: [] }])).toThrow('Invalid plan steps');
        book.put({ ...plan, status: 'Running', cursor: 1 });
        expect(book.add([plan])).toEqual([]);
        expect(book.complete('p').status).toBe('Completed');
        expect(() => {
            book.put({ ...plan, cursor: 3 });
        }).toThrow('Invalid plan steps');
    });
});
