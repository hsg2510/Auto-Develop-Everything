import { expect, it } from 'vitest';
import type { QaConclusion, QaStep } from '@ade/contracts';
import { causeOf, comesBack, unfoundedReason } from './index.js';
import { charter, conclusion, finding } from './testing/state.js';

const list = { role: 'list', name: 'To do' };
const remember: QaStep = { kind: 'remember', target: list };
const reload: QaStep = { kind: 'reload' };
const pressed = charter({ when: ['Press ‘Add’'] });
function reason(change: Partial<QaConclusion>, steps: readonly QaStep[], work = pressed) {
    const checks = [{ kind: 'text', text: 'Milk', present: true } as const];
    return unfoundedReason(conclusion({ checks, ...change }), work, steps);
}

it('QA-RUN-13 wants the steps of a criterion before a pass', () => {
    expect(reason({}, [])).toContain('"when"');
    expect(reason({}, [remember])).toContain('"when"');
    expect(reason({}, [reload])).toBeUndefined();
    // Without `when` the screen itself is the subject, and a failure is repeated anyway.
    expect(reason({}, [], charter({ when: [] }))).toBeUndefined();
    expect(reason({ verdict: 'failed' }, [])).toBeUndefined();
    expect(reason({ verdict: 'blocked' }, [])).toBeUndefined();
});

it.each(['passed', 'failed'] as const)('QA-RUN-15 compares only what can differ: %s', (verdict) => {
    const same = { verdict, checks: [{ kind: 'same', target: list } as const] };
    expect(reason(same, [reload])).toContain('nothing to compare');
    const other: QaStep = { kind: 'remember', target: { ...list, name: 'Done' } };
    expect(reason(same, [other, reload])).toContain('nothing to compare');
    expect(reason(same, [reload, remember])).toContain('no step was done');
    expect(reason(same, [remember, reload, remember])).toContain('no step was done');
    expect(reason(same, [remember, reload])).toBeUndefined();
});

it('QA-RUN-12 recognizes an error by its words without the changing parts', () => {
    const cause = causeOf(finding({ oracle: 'server-error', actual: '500 GET /todos/17' }));
    if (!cause) throw new Error('Expected a cause');
    const seen = (detail: string, kind: 'server-error' | 'page-error' = 'server-error') =>
        comesBack(cause, [{ kind, detail }]);
    expect(seen('500 GET /todos/18')).toBe(true);
    expect(seen('500 GET /users/17')).toBe(false);
    expect(seen('500 GET /todos/17', 'page-error')).toBe(false);
    expect(comesBack(cause, [])).toBe(false);
    expect(causeOf(finding())).toBeUndefined();
});
