import { expect, it } from 'vitest';
import type { Bug } from '@ade/contracts';
import {
    evaluateGate,
    planCharters,
    planRetests,
    testsNaming,
    type PlanOptions,
    type QaState,
} from './index.js';
import { bug, criterion, ledgerOf, probe, spec, state, testCase } from './testing/state.js';

const everything: PlanOptions = { only: [], all: false };
const planned = (value: QaState, options: Partial<PlanOptions> = {}) =>
    planCharters(value, { ...everything, ...options }).map(({ id }) => id);
const retested = (bugs: readonly Bug[], options: Partial<PlanOptions> = {}) =>
    planRetests(state({ bugs }), { ...everything, ...options }).map(({ id }) => id);

it('QA-CHECK-05 accepts only an active test as one that names an ID', () => {
    const active = testCase(['TODO-01', 'BUG-00000001']);
    const tests = [active, testCase(['TODO-01'], { active: false }), testCase(['TODO-011'])];
    expect(testsNaming('TODO-01', tests)).toEqual([active]);
    expect(testsNaming('BUG-00000001', tests)).toEqual([active]);
    expect(testsNaming('TODO-02', tests)).toEqual([]);
});

it('turns criteria and questions into charters', () => {
    const add = criterion('TODO-01', { risk: 'high' });
    const twice = probe('TODO-Q01');
    const todo = spec('TODO', { criteria: [add], probes: [twice] });
    const [first, second] = planCharters(state({ specs: [todo] }), everything);
    expect(first).toEqual({
        id: 'TODO-01',
        kind: 'criterion',
        specId: 'TODO',
        title: add.title,
        start: '/todos',
        role: 'member',
        given: add.given,
        when: add.when,
        expected: add.expected,
        risk: 'high',
        digest: ledgerOf([todo]).entries[0]!.digest,
    });
    expect(second).toMatchObject({
        id: 'TODO-Q01',
        kind: 'probe',
        title: twice.question,
        given: [],
        when: [],
        expected: [twice.question],
        risk: 'normal',
    });
});

it('orders criteria by risk across documents and puts questions last', () => {
    const specs = [
        spec('TODO', {
            criteria: [
                criterion('TODO-01', { risk: 'low' }),
                criterion('TODO-02'),
                criterion('TODO-03', { risk: 'high' }),
            ],
            probes: [probe('TODO-Q01')],
        }),
        spec('NOTE', {
            criteria: [criterion('NOTE-01', { risk: 'high' }), criterion('NOTE-02')],
            probes: [probe('NOTE-Q01')],
        }),
    ];
    expect(planned(state({ specs }))).toEqual([
        'TODO-03',
        'NOTE-01',
        'TODO-02',
        'NOTE-02',
        'TODO-01',
        'TODO-Q01',
        'NOTE-Q01',
    ]);
});

it('looks only at finished features that have a screen', () => {
    const criteria = [criterion('TODO-01')];
    const plan = (patch: Parameters<typeof spec>[1]) =>
        planned(state({ specs: [spec('TODO', { criteria, ...patch })] }), { all: true });
    expect(plan({})).toEqual(['TODO-01']);
    expect(plan({ status: 'draft' })).toEqual([]);
    expect(plan({ status: 'retired' })).toEqual([]);
    expect(plan({ route: null })).toEqual([]);
});

it('QA-RUN-01 leaves out criteria that a test of the right level proves', () => {
    const specs = [
        spec('TODO', {
            criteria: [
                criterion('TODO-01', { check: 'unit' }),
                criterion('TODO-02', { check: 'e2e' }),
                criterion('TODO-03', { check: 'unit' }),
                criterion('TODO-04', { check: 'qa' }),
            ],
        }),
    ];
    const tests = [
        testCase(['TODO-01', 'TODO-02', 'TODO-04']),
        testCase(['TODO-03'], { active: false }),
    ];
    expect(planned(state({ specs, tests }))).toEqual(['TODO-02', 'TODO-03', 'TODO-04']);
    expect(planned(state({ specs, tests }), { all: true })).toHaveLength(4);
    expect(planned(state({ specs, tests }), { only: ['TODO-01'] })).toEqual(['TODO-01']);
    // The feature is named, but not the criterion that a test already proves.
    expect(planned(state({ specs, tests }), { only: ['TODO'] })).not.toContain('TODO-01');
});

it('repeats only what has not passed since the document or the code changed', () => {
    const todo = spec('TODO', { criteria: [criterion('TODO-01')], probes: [probe('TODO-Q01')] });
    const ledger = ledgerOf([todo]);
    expect(planned(state({ specs: [todo], ledger }))).toEqual([]);
    expect(planned(state({ specs: [todo], ledger }), { all: true })).toHaveLength(2);
    expect(planned(state({ specs: [todo], ledger }), { only: ['TODO'] })).toEqual([]);
    expect(planned(state({ specs: [todo], ledger }), { only: ['TODO-Q01'] })).toEqual(['TODO-Q01']);
    const changed = { ...todo, codeDigest: 'c'.repeat(24) };
    expect(planned(state({ specs: [changed], ledger }))).toEqual(['TODO-01', 'TODO-Q01']);
    for (const result of ['bug', 'suspected', 'blocked'] as const) {
        const unproved = ledgerOf([todo], result);
        expect(planned(state({ specs: [todo], ledger: unproved }))).toHaveLength(2);
    }
});

it('tries an open bug again instead of its subject', () => {
    const specs = [spec('TODO', { criteria: [criterion('TODO-01'), criterion('TODO-02')] })];
    const open = state({ specs, bugs: [bug('1')] });
    expect(planned(open)).toEqual(['TODO-02']);
    expect(planned(open, { all: true })).toEqual(['TODO-02']);
    expect(planned(open, { only: ['TODO-01'] })).toEqual([]);
    const settled = state({ specs, bugs: [bug('1', { status: 'needs-test' })] });
    expect(planned(settled)).toEqual(['TODO-01', 'TODO-02']);
});

it('orders retests by severity, age and ID', () => {
    const bugs = [
        bug('5', { severity: 'minor', firstSeenAt: 1 }),
        bug('4', { firstSeenAt: 7 }),
        bug('3', { firstSeenAt: 7 }),
        bug('2', { firstSeenAt: 3, status: 'needs-test' }),
        bug('1', { severity: 'critical', firstSeenAt: 9 }),
    ];
    expect(retested(bugs)).toEqual([
        'BUG-00000001',
        'BUG-00000002',
        'BUG-00000003',
        'BUG-00000004',
        'BUG-00000005',
    ]);
});

it('tries a closed bug again only on request', () => {
    const bugs = [bug('1', { status: 'closed' }), bug('2')];
    expect(retested(bugs)).toEqual(['BUG-00000002']);
    expect(retested(bugs, { all: true })).toHaveLength(2);
    expect(retested(bugs, { only: ['BUG-00000001'] })).toEqual(['BUG-00000001']);
    expect(retested(bugs, { only: ['TODO'] })).toEqual(['BUG-00000002']);
    expect(retested(bugs, { only: ['TODO'], all: true })).toHaveLength(2);
});

it('selects by feature, subject or bug', () => {
    const specs = [
        spec('TODO', { criteria: [criterion('TODO-01'), criterion('TODO-02')] }),
        spec('NOTE', { probes: [probe('NOTE-Q01')] }),
    ];
    const bugs = [
        bug('1', { status: 'needs-test' }),
        bug('2', { specId: 'NOTE', subjectId: 'NOTE-Q01', status: 'needs-test' }),
    ];
    const plan = (...only: string[]) => {
        const options = { only, all: false };
        const both = [planCharters, planRetests] as const;
        return both.flatMap((run) => run(state({ specs, bugs }), options).map(({ id }) => id));
    };
    expect(plan('NOTE')).toEqual(['NOTE-Q01', 'BUG-00000002']);
    expect(plan('TODO-01')).toEqual(['TODO-01', 'BUG-00000001']);
    expect(plan('TODO-02')).toEqual(['TODO-02']);
    expect(plan('BUG-00000002')).toEqual(['BUG-00000002']);
    expect(plan('TODO-02', 'BUG-00000002')).toEqual(['TODO-02', 'BUG-00000002']);
});

it('refuses a selection that matches nothing', () => {
    const value = state({
        specs: [spec('TODO', { status: 'draft', criteria: [criterion('TODO-01')] })],
        bugs: [bug('1', { specId: 'GONE', subjectId: 'GONE-01' })],
    });
    for (const plan of [planCharters, planRetests]) {
        expect(() => plan(value, { only: ['TODO', 'TODO-09'], all: false })).toThrow(
            'Unknown QA subject'
        );
        expect(() => plan(value, { only: ['BUG-00000009'], all: true })).toThrow(
            'Unknown QA subject'
        );
        // Known, although there is nothing to do for it.
        expect(plan(value, { only: ['TODO-01'], all: false })).toEqual([]);
        expect(() => plan(value, { only: ['GONE', 'GONE-01'], all: false })).not.toThrow();
    }
});

it('QA-RUN-21 leaves a decision table to the tests, even when everything is repeated', () => {
    const cases = criterion('TODO-01', { check: 'unit', byCase: true });
    const value = state({ specs: [spec('TODO', { criteria: [cases, criterion('TODO-02')] })] });
    for (const options of [{}, { all: true }, { only: ['TODO'] }])
        expect(planned(value, options)).toEqual(['TODO-02']);
    expect(planned(value, { only: ['TODO-01'] })).toEqual([]);
    expect(evaluateGate(value).blockers[0]).toMatchObject({ kind: 'missing-test', id: 'TODO-01' });
});
