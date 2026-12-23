import { expect, it } from 'vitest';
import type { QaCheck, QaConclusion, QaSignal } from '@ade/contracts';
import { QaBudget, judge } from './index.js';
import { conclusion } from './testing/state.js';

const milk: QaCheck = { kind: 'text', text: 'Milk', present: true };
const eggs: QaCheck = { kind: 'count', text: 'Eggs', count: 1 };
const refused: QaSignal = { kind: 'write-blocked', detail: 'POST https://pay.example' };
function measured(
    verdict: QaConclusion['verdict'],
    held: readonly boolean[],
    signals: readonly QaSignal[] = [],
    actual = ''
) {
    const checks = [milk, eggs].slice(0, held.length);
    const results = checks.map((check, index) => ({ check, held: held[index]! }));
    return judge(conclusion({ verdict, checks, actual }), results, signals);
}

it('accepts a pass only when every check holds', () => {
    expect(measured('passed', [true, true])).toEqual({ kind: 'passed' });
    expect(measured('passed', [true], [refused])).toEqual({ kind: 'passed' });
    expect(measured('passed', [])).toMatchObject({ kind: 'rejected' });
    const refusal = measured('passed', [true, false]);
    expect(refusal).toMatchObject({ kind: 'rejected' });
    expect(refusal).toHaveProperty('objection', expect.stringContaining(JSON.stringify([eggs])));
    expect(refusal).not.toHaveProperty('objection', expect.stringContaining('Milk'));
});

it('confirms a failure by the first check that does not hold', () => {
    expect(measured('failed', [false, false])).toEqual({ kind: 'failed', check: milk });
    expect(measured('failed', [true, false])).toEqual({ kind: 'failed', check: eggs });
});

it('rejects a failure that the page contradicts and names the checks', () => {
    const refusal = measured('failed', [true, true]);
    expect(refusal).toMatchObject({ kind: 'rejected' });
    expect(refusal).toHaveProperty(
        'objection',
        expect.stringContaining(JSON.stringify([milk, eggs]))
    );
});

it('leaves a failure without any check to a person', () => {
    expect(measured('failed', [])).toEqual({
        kind: 'suspected',
        reason: expect.stringContaining('사람') as string,
    });
});

it('does not trust a failure after a refused change', () => {
    const blocked = { kind: 'blocked', reason: expect.stringContaining('차단') as string };
    expect(measured('failed', [false], [refused])).toEqual(blocked);
    expect(measured('failed', [], [refused])).toEqual(blocked);
    const error: QaSignal = { kind: 'page-error', detail: 'TypeError' };
    expect(measured('failed', [false], [error])).toMatchObject({ kind: 'failed' });
});

it('keeps the reason of the model for blocked work', () => {
    expect(measured('blocked', [], [], 'Login is needed')).toEqual({
        kind: 'blocked',
        reason: 'Login is needed',
    });
    expect(measured('blocked', [false], [], '  ')).toEqual({
        kind: 'blocked',
        reason: '확인을 끝까지 진행하지 못했습니다.',
    });
});

it('refuses results that belong to other checks', () => {
    const value = conclusion({ checks: [milk, eggs] });
    expect(() => judge(value, [{ check: milk, held: true }], [])).toThrow('do not match');
});

it('spends turns and steps separately and never more than allowed', () => {
    const budget = new QaBudget({ maxTurns: 1, maxSteps: 2 });
    expect(budget.takeTurn()).toBe(true);
    expect(budget.takeTurn()).toBe(false);
    expect(budget.turnsLeft).toBe(0);
    expect(budget.stepsLeft).toBe(2);
    expect([budget.takeStep(), budget.takeStep(), budget.takeStep()]).toEqual([true, true, false]);
    expect(budget.stepsLeft).toBe(0);
    expect(() => new QaBudget({ maxTurns: -1, maxSteps: 2 })).toThrow(RangeError);
    expect(() => new QaBudget({ maxTurns: 1, maxSteps: 0.5 })).toThrow(RangeError);
});
