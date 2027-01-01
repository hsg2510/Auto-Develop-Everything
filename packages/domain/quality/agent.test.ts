import type { AgentOutcome, CheckCard, Spec } from '@ade/contracts';
import { expect, it } from 'vitest';
import {
    cardProblems,
    coverageOf,
    emptied,
    freshnessOf,
    lostCoverage,
    manifestProblems,
    notices,
    strayViolation,
    verdictOf,
} from './index.js';
import { card, files, manifest, registrationOf } from './testing/agent.js';
import { criterion, probe, spec, testCase } from './testing/state.js';

const todo = spec('TODO', {
    criteria: [criterion('TODO-01'), criterion('TODO-02')],
    probes: [probe('TODO-Q01')],
});
function messages(patch: Partial<CheckCard>, specs: readonly Spec[] = [todo]): string {
    return cardProblems(card('entry-shown', ['TODO-01'], patch), specs, files)
        .map(({ message }) => message)
        .join('\n');
}

const quote = { criterion: 'TODO-01', quote: 'The entry is in the list' };
it.each([
    ['none', [{ ...quote, quote: 'Press ‘Add’' }], /TODO-01.*그대로 인용한 근거가 없습니다/u],
    [
        'an invented sentence',
        [quote, { ...quote, quote: 'Sorted by date' }],
        /찾지 못했습니다: Sorted/u,
    ],
    ['the implementation', [quote, { ...quote, file: 'src/todos.ts' }], /구현은 정답의 근거가/u],
    ['a missing file', [quote, { ...quote, file: 'tests/none.py' }], /읽을 수 없습니다/u],
    ['the criterion', [{ ...quote, quote: '`The  entry` is in the list' }], /^$/u],
    [
        'the criterion and a test',
        [quote, { ...quote, quote: '["Milk"]', file: 'tests/todos.py' }],
        /^$/u,
    ],
])('QA-AGENT-03 judges a check whose evidence is %s', (_name, evidence, expected) => {
    expect(messages({ evidence })).toMatch(expected);
});
it('QA-AGENT-03 wants an example and a defect for every criterion that a check claims', () => {
    const covers = ['TODO-01', 'TODO-02'];
    const evidence = covers.map((id) => ({ ...quote, criterion: id }));
    const text = messages({ covers, evidence });
    expect(text).toMatch(/TODO-02.*틀린 예시/u);
    expect(text).toMatch(/TODO-02.*결함/u);
    expect(messages({ reads: ['src/gone.ts'] })).toMatch(/src\/gone\.ts/u);
});
it('QA-AGENT-03 accepts neither a draft nor an unknown criterion', () => {
    expect(messages({}, [{ ...todo, status: 'draft' }])).toMatch(/ready 명세에 없는/u);
    expect(messages({}, [])).toMatch(/ready 명세에 없는/u);
});
it('QA-AGENT-03 refuses names in the manifest that lead nowhere', () => {
    const reason = 'Covered by the team';
    const found = manifestProblems(
        {
            version: 1,
            excluded: [
                { id: 'TODO-09', reason },
                { id: 'TODO-01', reason },
            ],
            defects: [{ check: 'nothing', reason }],
        },
        [card('entry-shown', ['TODO-01'])],
        [todo]
    );
    expect(found).toHaveLength(3);
});

it('QA-AGENT-04 empties an observation without changing its shape', () => {
    expect(emptied({ rows: [{ a: 1 }], time: '09:30', open: true, count: 3, no: null })).toEqual({
        rows: [],
        time: '',
        open: false,
        count: 0,
        no: null,
    });
});
it('QA-AGENT-05 counts only a violation of the broken criterion as noticed', () => {
    const violation = { criterion: 'TODO-02', expected: 'x', actual: 'y' };
    expect(notices([violation], 'TODO-02')).toBe(true);
    expect(notices([violation], 'TODO-01')).toBe(false);
    expect(notices([], 'TODO-01')).toBe(false);
    expect(strayViolation(card('entry-shown', ['TODO-01']), [violation])).toBe('TODO-02');
});

it('QA-AGENT-08 names the criteria that a new version would give up', () => {
    const current = registrationOf([card('one', ['TODO-01']), card('two', ['TODO-02'])], [todo]);
    const next = [card('one', ['TODO-01'])];
    expect(lostCoverage(current, next, manifest, [todo])).toEqual(['TODO-02']);
    const excluded = [{ id: 'TODO-02', reason: 'Not used any more' }];
    expect(lostCoverage(current, next, { excluded }, [todo])).toEqual([]);
    const shorter = { ...todo, criteria: [criterion('TODO-01')] };
    expect(lostCoverage(current, next, manifest, [shorter])).toEqual([]);
});

function results(...list: readonly AgentOutcome['result'][]) {
    return list.map((result) => ({ result }));
}
it.each([
    ['everything passed', results('passed', 'passed'), [], false, 'passed'],
    ['one violation', results('passed', 'failed', 'stale'), [], false, 'failed'],
    ['a criterion is left', results('passed'), ['TODO-02'], false, 'incomplete'],
    ['a criterion is left out by the user', results('passed'), ['TODO-02'], true, 'passed'],
    ['a stale check', results('passed', 'stale'), [], false, 'incomplete'],
    ['a blocked check', results('passed', 'blocked'), [], false, 'incomplete'],
    ['an unverified check', results('passed', 'unverified'), [], true, 'incomplete'],
    ['a skipped check', results('passed', 'skipped'), [], true, 'incomplete'],
    ['no check at all', results(), [], true, 'incomplete'],
] as const)(
    'QA-AGENT-10 judges a run in which %s',
    (_name, outcomes, uncovered, partial, verdict) => {
        expect(verdictOf(outcomes, { uncovered }, partial)).toBe(verdict);
    }
);
it('QA-AGENT-10 tells apart who watches a criterion', () => {
    const shown = spec('TODO', {
        criteria: [
            criterion('TODO-01'),
            criterion('TODO-02', { check: 'unit' }),
            criterion('TODO-03'),
            criterion('TODO-04', { check: 'unit' }),
        ],
        probes: [probe('TODO-Q01')],
    });
    const hidden = spec('API', { route: null, criteria: [criterion('API-01', { check: 'unit' })] });
    const tests = [testCase(['TODO-02']), testCase(['TODO-04'], { active: false })];
    expect(
        coverageOf({ specs: [shown, hidden], tests }, [card('one', ['TODO-01'])], {
            excluded: [{ id: 'TODO-03', reason: 'Checked by hand' }],
        })
    ).toEqual({
        checked: ['TODO-01'],
        tested: ['TODO-02'],
        excluded: ['TODO-03'],
        uncovered: ['TODO-04', 'TODO-Q01'],
    });
});

const registered = registrationOf([card('one', ['TODO-01'])], [todo]).checks[0]!;
const moved = new Map(files).set('src/todos.ts', { digest: 'e'.repeat(24), text: '', test: false });
const reworded = spec('TODO', {
    criteria: [criterion('TODO-01', { expected: ['The entry is in the list twice'] })],
});
it.each([
    ['nothing', todo, files, 'fresh'],
    ['the code of the feature', { ...todo, codeDigest: 'f'.repeat(24) }, files, 'reprove'],
    ['a file that the author read', todo, moved, 'reprove'],
    ['the wording', reworded, files, 'rewrite'],
    ['another criterion', { ...todo, criteria: [criterion('TODO-01')] }, files, 'fresh'],
    ['the criterion, which is gone', { ...todo, criteria: [] }, files, 'remove'],
] as const)('QA-AGENT-20 classifies a change of %s', (_name, now, known, expected) => {
    expect(freshnessOf(registered, [now], known)).toBe(expected);
});
it('QA-AGENT-20 asks for a new author when an example has lost its quotation', () => {
    const evidence = [quote, { ...quote, quote: '["Milk"]', file: 'tests/todos.py' }];
    const [check] = registrationOf([card('one', ['TODO-01'], { evidence })], [todo]).checks;
    const other = new Map(files).set('tests/todos.py', {
        digest: 'e'.repeat(24),
        text: '',
        test: true,
    });
    expect(freshnessOf(check!, [todo], other)).toBe('rewrite');
});
it('QA-AGENT-11 proves a check again that has never been seen to pass', () => {
    expect(freshnessOf({ ...registered, proof: 'disputed' }, [todo], files)).toBe('reprove');
});

it('QA-CHECK-13 exclusions cannot hide a required E2E test', () => {
    const specs = [spec('TODO', { criteria: [criterion('TODO-01', { check: 'e2e' })] })];
    const manifest = { excluded: [{ id: 'TODO-01', reason: 'handled elsewhere' }] };
    const coverage = (tests: ReturnType<typeof testCase>[]) =>
        coverageOf({ specs, tests }, [], manifest, true);
    expect(coverage([]).uncovered).toEqual(['TODO-01']);
    expect(coverage([testCase(['TODO-01'])]).uncovered).toEqual(['TODO-01']);
    expect(coverage([testCase(['TODO-01'], { level: 'e2e' })]).tested).toEqual(['TODO-01']);
});
