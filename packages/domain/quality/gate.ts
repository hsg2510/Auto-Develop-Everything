import type { Bug, Criterion, QaGate, Spec, TestLevel } from '@ade/contracts';
import { standing, type Standing } from './ledger.js';
import { livingBugs, tested, testsNaming, usable, type QaState, type Subject } from './state.js';
import { brief } from './wording.js';

type Blocker = QaGate['blockers'][number];

const levels: Readonly<Record<TestLevel, string>> = { unit: '단위', e2e: 'e2e' };
const unproved: Readonly<Record<Exclude<Standing, 'passed'>, string>> = {
    unchecked: '항목을 아직 확인하지 않았습니다. QA를 실행하세요.',
    outdated: '항목을 확인한 뒤 명세나 코드가 바뀌었습니다. QA로 다시 확인하세요.',
    bug: '항목에서 버그가 나왔습니다. 고친 뒤 QA로 다시 확인하세요.',
    suspected: '항목은 문제가 의심되지만 판정하지 못했습니다. 직접 확인하고 명세를 구체화하세요.',
    blocked: '항목을 끝까지 확인하지 못했습니다. 막힌 이유를 해결하고 QA로 다시 확인하세요.',
};
function about({ title }: { readonly title: string }): string {
    return `‘${brief(title, 120)}’`;
}

function ready({ specs }: QaState): readonly Spec[] {
    return specs.filter(({ status }) => status === 'ready');
}
/** Statements that only QA can confirm. Without a screen there is nothing to use. */
function qaSubjects(spec: Spec): readonly Subject[] {
    if (!usable(spec)) return [];
    return [...spec.criteria.filter(({ check }) => check === 'qa'), ...spec.probes];
}

function specProblems({ problems }: QaState): readonly Blocker[] {
    return problems.map(({ file, line, message }) => ({
        kind: 'spec-problem',
        id: file,
        message: `${String(line)}번째 줄: ${brief(message, 1000)}`,
    }));
}
function missingTest(criterion: Criterion, { tests }: QaState): readonly Blocker[] {
    const { id, check } = criterion;
    if (check === 'qa' || tested(criterion, tests)) return [];
    const [other] = testsNaming(id, tests);
    const lack =
        other === undefined
            ? `조건을 확인하는 ${levels[check]} 테스트가 없습니다.`
            : `조건에는 ${levels[check]} 테스트가 필요하지만 ${levels[other.level]} 테스트만 있습니다.`;
    const advice = `제목에 이 ID를 적은 ${levels[check]} 테스트를 추가하세요.`;
    return [{ kind: 'missing-test', id, message: `${about(criterion)} ${lack} ${advice}` }];
}
function unverified(spec: Spec, { ledger }: QaState): readonly Blocker[] {
    return qaSubjects(spec).flatMap((subject): readonly Blocker[] => {
        const last = standing(ledger, spec, subject);
        if (last === 'passed') return [];
        const title = 'question' in subject ? subject.question : subject.title;
        const message = `${about({ title })} ${unproved[last]}`;
        return [{ kind: 'unverified', id: subject.id, message }];
    });
}
function openBug(bug: Bug): readonly Blocker[] {
    if (bug.status !== 'open') return [];
    const message = `${about(bug)} 버그가 남아 있습니다. 고친 뒤 QA로 다시 확인하세요.`;
    return [{ kind: 'open-bug', id: bug.id, message }];
}
function untestedBug(bug: Bug, { tests }: QaState, requireLevel: boolean): readonly Blocker[] {
    const { id, status, testLevel } = bug;
    const named = testsNaming(id, tests).some((test) => !requireLevel || test.level === testLevel);
    if (status === 'open' || (status === 'closed' && named)) return [];
    const lack = `버그가 다시 생기는지 확인하는 테스트가 없습니다. 제목에 이 ID를 적은 ${levels[testLevel]} 테스트를 추가하세요.`;
    const rest = '버그의 테스트가 생겼습니다. QA로 다시 확인해 버그를 닫으세요.';
    return [{ kind: 'untested-bug', id, message: `${about(bug)} ${named ? rest : lack}` }];
}

function counts(state: QaState): QaGate['counts'] {
    const { specs, tests, ledger } = state;
    const bugs = livingBugs(state);
    const done = ready(state);
    const criteria = done.flatMap((spec) => spec.criteria);
    const verified = done.flatMap((spec) =>
        qaSubjects(spec).filter((subject) => standing(ledger, spec, subject) === 'passed')
    );
    const closed = bugs.filter(({ status }) => status === 'closed');
    return {
        specs: specs.filter(({ status }) => status !== 'retired').length,
        drafts: specs.filter(({ status }) => status === 'draft').length,
        criteria: criteria.length,
        tested: criteria.filter((criterion) => tested(criterion, tests)).length,
        verified: verified.length,
        openBugs: bugs.length - closed.length,
        closedBugs: closed.length,
    };
}
/** Whether the project may be called finished, and if not, everything that is still to do. */
export function evaluateGate(state: QaState): QaGate {
    return evaluate(state, false);
}
function evaluate(state: QaState, requireLevel: boolean): QaGate {
    const done = ready(state);
    const criteria = done.flatMap((spec) => spec.criteria);
    const bugs = livingBugs(state);
    const blockers = [
        ...specProblems(state),
        ...criteria.flatMap((criterion) => missingTest(criterion, state)),
        ...done.flatMap((spec) => unverified(spec, state)),
        ...bugs.flatMap((bug) => openBug(bug)),
        ...bugs.flatMap((bug) => untestedBug(bug, state, requireLevel)),
    ];
    const { warnings } = state;
    return { ready: blockers.length === 0, blockers, warnings, counts: counts(state) };
}

/** Pending CI work stays visible. Development cannot discharge a bug without its regression test. */
export function developmentGate(
    state: QaState
): QaGate & { readonly deferred: readonly Blocker[] } {
    const gate = evaluate(state, true);
    const pending = new Set(
        livingBugs(state)
            .filter(
                (bug) =>
                    bug.status !== 'closed' &&
                    testsNaming(bug.id, state.tests).some((test) => test.level === bug.testLevel)
            )
            .map((bug) => bug.id)
    );
    const waits = (item: Blocker) =>
        item.kind === 'unverified' ||
        ((item.kind === 'open-bug' || item.kind === 'untested-bug') && pending.has(item.id));
    const blockers = gate.blockers.filter((item) => !waits(item));
    return {
        ...gate,
        blockers,
        ready: blockers.length === 0,
        deferred: gate.blockers.filter((item) => waits(item)),
    };
}
