import { expect, it } from 'vitest';
import { gateSchema } from '@ade/contracts';
import {
    developmentGate,
    evaluateGate,
    planRetests,
    pruneLedger,
    recordResult,
    type QaState,
} from './index.js';
import { bug, criterion, ledgerOf, probe, spec, state, testCase } from './testing/state.js';

const kinds = (value: QaState) =>
    evaluateGate(value).blockers.map(({ kind, id }) => kind + ' ' + id);
const messages = (value: QaState) => evaluateGate(value).blockers.map(({ message }) => message);

it('is ready when tests, QA and bugs leave nothing open', () => {
    const specs = [
        spec('TODO', {
            criteria: [
                criterion('TODO-01', { check: 'unit' }),
                criterion('TODO-02', { check: 'e2e' }),
                criterion('TODO-03'),
            ],
            probes: [probe('TODO-Q01')],
        }),
        spec('NOTE', { status: 'draft', criteria: [criterion('NOTE-01', { check: 'unit' })] }),
        spec('GONE', { status: 'retired', criteria: [criterion('GONE-01')] }),
        // Nobody can look at a feature without a screen.
        spec('SYNC', { route: null, probes: [probe('SYNC-Q01')] }),
    ];
    const tests = [
        testCase(['TODO-01', 'BUG-00000001']),
        testCase(['TODO-02', 'TODO-03'], { level: 'e2e' }),
    ];
    const bugs = [bug('1', { status: 'closed' })];
    const gate = evaluateGate(state({ specs, tests, bugs, ledger: ledgerOf(specs) }));
    expect(gate).toEqual({
        ready: true,
        blockers: [],
        warnings: [],
        counts: {
            specs: 3,
            drafts: 1,
            criteria: 3,
            tested: 2,
            verified: 2,
            openBugs: 0,
            closedBugs: 1,
        },
    });
    expect(evaluateGate(state()).ready).toBe(true);
});

it('QA-CHECK-01 lists everything that is left, grouped by kind', () => {
    const value = state({
        specs: [
            spec('TODO', {
                criteria: [criterion('TODO-01'), criterion('TODO-02', { check: 'unit' })],
                probes: [probe('TODO-Q01')],
            }),
            spec('NOTE', { criteria: [criterion('NOTE-01', { check: 'e2e' })] }),
        ],
        problems: [{ file: 'docs/specs/todo.md', line: 12, message: '검증 항목이 없습니다.' }],
        bugs: [
            bug('1', { status: 'closed' }),
            bug('2', { status: 'needs-test' }),
            bug('3'),
            bug('4', { status: 'closed' }),
        ],
        tests: [testCase(['BUG-00000004'])],
    });
    expect(kinds(value)).toEqual([
        'spec-problem docs/specs/todo.md',
        'missing-test TODO-02',
        'missing-test NOTE-01',
        'unverified TODO-01',
        'unverified TODO-Q01',
        'open-bug BUG-00000003',
        'untested-bug BUG-00000001',
        'untested-bug BUG-00000002',
    ]);
    const gate = evaluateGate(value);
    expect(gate.ready).toBe(false);
    expect(gate.blockers[0]?.message).toBe('12번째 줄: 검증 항목이 없습니다.');
    expect(gate.counts).toMatchObject({ openBugs: 2, closedBugs: 2, tested: 0, verified: 0 });
    expect(gateSchema.parse(gate)).toEqual(gate);
});

it('shows warnings without waiting for them', () => {
    const warnings = [{ file: 'docs/specs/todo.md', line: 12, message: '모호한 표현' }];
    expect(evaluateGate(state({ warnings }))).toMatchObject({ ready: true, warnings });
});

it('says when only a test of another level exists', () => {
    const specs = [spec('TODO', { criteria: [criterion('TODO-01', { check: 'e2e' })] })];
    const [none] = messages(state({ specs }));
    const [unit] = messages(state({ specs, tests: [testCase(['TODO-01'])] }));
    expect(none).toContain('e2e 테스트가 없습니다');
    expect(unit).toContain('단위 테스트만 있습니다');
    const skipped = testCase(['TODO-01'], { level: 'e2e', active: false });
    expect(messages(state({ specs, tests: [skipped] }))).toEqual([none]);
});

it('needs tests, but no QA, for a finished feature without a screen', () => {
    const criteria = [criterion('SYNC-01', { check: 'unit' }), criterion('SYNC-02')];
    const specs = [spec('SYNC', { route: null, criteria, probes: [probe('SYNC-Q01')] })];
    expect(kinds(state({ specs }))).toEqual(['missing-test SYNC-01']);
});

it('tells apart why a statement is not confirmed', () => {
    const todo = spec('TODO', { criteria: [criterion('TODO-01')] });
    const current = ledgerOf([todo]);
    const changed = { ...todo, codeDigest: 'd'.repeat(24) };
    const said = [
        messages(state({ specs: [todo] })),
        messages(state({ specs: [changed], ledger: current })),
        ...(['bug', 'suspected', 'blocked'] as const).map((result) =>
            messages(state({ specs: [todo], ledger: ledgerOf([todo], result) }))
        ),
    ].map((list) => list.join('\n'));
    expect(said[0]).toContain('아직 확인하지 않았습니다');
    expect(said[1]).toContain('명세나 코드가 바뀌었습니다');
    expect(said[2]).toContain('버그가 나왔습니다');
    expect(said[3]).toContain('의심');
    expect(said[4]).toContain('막힌');
    expect(new Set(said).size).toBe(5);
    expect(kinds(state({ specs: [todo], ledger: current }))).toEqual([]);
});

it('asks for another run once a test names a repaired bug', () => {
    const bugs = [bug('1', { status: 'needs-test' })];
    const [lack] = messages(state({ bugs }));
    const [rest] = messages(state({ bugs, tests: [testCase(['BUG-00000001'])] }));
    expect(lack).toContain('테스트를 추가하세요');
    expect(rest).toContain('버그를 닫으세요');
});

it('keeps one sorted entry per subject', () => {
    const entry = { id: 'TODO-02', result: 'passed', digest: 'a'.repeat(24), at: 1 } as const;
    const first = recordResult({ version: 1, entries: [] }, entry);
    const second = recordResult(first, { ...entry, id: 'TODO-01', result: 'bug' });
    const third = recordResult(second, { ...entry, result: 'blocked', at: 5 });
    expect(third.entries.map(({ id, result, at }) => [id, result, at])).toEqual([
        ['TODO-01', 'bug', 1],
        ['TODO-02', 'blocked', 5],
    ]);
    expect(first.entries).toEqual([entry]);
});

it('forgets results of removed statements and features', () => {
    const todo = spec('TODO', {
        criteria: [criterion('TODO-01'), criterion('TODO-02')],
        probes: [probe('TODO-Q01')],
    });
    const gone = spec('GONE', { criteria: [criterion('GONE-01')] });
    const draft = spec('NOTE', { status: 'draft', criteria: [criterion('NOTE-01')] });
    const ledger = ledgerOf([todo, gone, draft]);
    const specs = [
        { ...todo, criteria: todo.criteria.slice(0, 1) },
        { ...gone, status: 'retired' as const },
        draft,
    ];
    expect(pruneLedger(ledger, specs).entries.map(({ id }) => id)).toEqual([
        'TODO-01',
        'TODO-Q01',
        'NOTE-01',
    ]);
});

it('does not ask for work on the bugs of a feature that was removed', () => {
    const specs = [spec('TODO', { status: 'retired', criteria: [criterion('TODO-01')] })];
    const bugs = [bug('1'), bug('2', { status: 'needs-test' }), bug('3', { status: 'closed' })];
    const value = state({ specs, bugs: bugs.map((item) => ({ ...item, specId: 'TODO' })) });
    expect(evaluateGate(value)).toMatchObject({ ready: true, blockers: [] });
    expect(planRetests(value, { only: [], all: false })).toEqual([]);
});

it('QA-CHECK-12 defers browser work only when regression tests are present', () => {
    const specs = [
        spec('TODO', {
            criteria: [criterion('TODO-01'), criterion('TODO-02', { check: 'e2e' })],
            probes: [probe('TODO-Q01')],
        }),
    ];
    const bugs = [bug('1'), bug('2', { status: 'needs-test' })];
    const before = state({ specs, bugs, tests: [testCase(['TODO-02', 'BUG-00000001'])] });
    expect(developmentGate(before).blockers.map((b) => b.kind)).toEqual([
        'missing-test',
        'open-bug',
        'untested-bug',
    ]);
    const fixed = {
        ...before,
        tests: [testCase(['TODO-02', 'BUG-00000001', 'BUG-00000002'], { level: 'e2e' })],
    };
    const gate = developmentGate(fixed);
    expect(gate.ready).toBe(true);
    expect(gate.deferred.map((b) => b.id)).toEqual([
        'TODO-01',
        'TODO-Q01',
        'BUG-00000001',
        'BUG-00000002',
    ]);
    expect(gate.counts.verified).toBe(0);
    expect(evaluateGate(fixed).ready).toBe(false);
    const closed = { ...fixed, bugs: [bug('3', { status: 'closed' })] };
    const regression = (level: 'unit' | 'e2e') =>
        developmentGate({
            ...closed,
            tests: [...fixed.tests, testCase(['BUG-00000003'], { level })],
        });
    expect(regression('unit').blockers).toMatchObject([
        { kind: 'untested-bug', id: 'BUG-00000003' },
    ]);
    expect(regression('e2e').ready).toBe(true);
    expect(
        developmentGate({ ...fixed, problems: [{ file: 'bad', line: 1, message: 'broken' }] }).ready
    ).toBe(false);
});
