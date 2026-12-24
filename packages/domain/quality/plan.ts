import type { Bug, BugSeverity, Charter, QaRisk, Spec } from '@ade/contracts';
import { subjectDigest } from './digest.js';
import { standing } from './ledger.js';
import {
    byText,
    livingBugs,
    subjectsOf,
    tested,
    usable,
    type QaState,
    type Subject,
} from './state.js';

export interface PlanOptions {
    /** IDs of features, criteria, probes or bugs. Empty means everything. */
    readonly only: readonly string[];
    /** Also repeats what a test or an earlier run has already proved. */
    readonly all: boolean;
}

const severities: Readonly<Record<BugSeverity, number>> = { critical: 0, major: 1, minor: 2 };
const risks: Readonly<Record<QaRisk, number>> = { high: 0, normal: 1, low: 2 };
const afterCriteria = 3;

// A misspelled ID must not look like a run in which everything was fine.
function assertKnown({ specs, bugs }: QaState, only: readonly string[]): void {
    const known = new Set([
        ...specs.flatMap((spec) => [spec.id, ...subjectsOf(spec).map(({ id }) => id)]),
        ...bugs.flatMap(({ id, subjectId, specId }) => [id, subjectId, specId]),
    ]);
    if (only.some((id) => !known.has(id))) throw new Error('Unknown QA subject');
}
function selected(ids: readonly string[], only: readonly string[]): boolean {
    return only.length === 0 || ids.some((id) => only.includes(id));
}

function byUrgency(one: Bug, other: Bug): number {
    return (
        severities[one.severity] - severities[other.severity] ||
        one.firstSeenAt - other.firstSeenAt ||
        byText(one.id, other.id)
    );
}
/** Bugs to try again. A closed one has a test, so it needs `all` or its own ID in `only`. */
export function planRetests(state: QaState, { only, all }: PlanOptions): readonly Bug[] {
    assertKnown(state, only);
    return livingBugs(state)
        .filter(({ id, subjectId, specId }) => selected([id, subjectId, specId], only))
        .filter(({ id, status }) => all || status !== 'closed' || only.includes(id))
        .toSorted(byUrgency);
}

function proved({ tests, ledger }: QaState, spec: Spec, subject: Subject): boolean {
    if ('check' in subject && tested(subject, tests)) return true;
    return standing(ledger, spec, subject) === 'passed';
}
function due(state: QaState, spec: Spec, subject: Subject, options: PlanOptions): boolean {
    const { only, all } = options;
    if (!selected([subject.id, spec.id], only)) return false;
    // One visit ends in one case, so it can neither prove nor refute the others.
    if ('byCase' in subject && subject.byCase) return false;
    // Trying the bug again answers the same question for less.
    if (state.bugs.some((bug) => bug.status === 'open' && bug.subjectId === subject.id))
        return false;
    return all || only.includes(subject.id) || !proved(state, spec, subject);
}
/** The part of a charter that the document states. */
type Work = Omit<Charter, 'id' | 'specId' | 'start' | 'role' | 'digest'>;

function work(subject: Subject): Work {
    if ('question' in subject) {
        const { question } = subject;
        const empty = { given: [], when: [] };
        return { kind: 'probe', title: question, ...empty, expected: [question], risk: 'normal' };
    }
    const { title, given, when, expected, risk } = subject;
    return { kind: 'criterion', title, given, when, expected, risk };
}
function chartersOf(state: QaState, spec: Spec, options: PlanOptions): readonly Charter[] {
    const [role] = spec.roles;
    if (!usable(spec) || role === undefined) return [];
    return subjectsOf(spec)
        .filter((subject) => due(state, spec, subject, options))
        .map((subject) => ({
            id: subject.id,
            specId: spec.id,
            start: spec.route,
            role,
            digest: subjectDigest(spec, subject),
            ...work(subject),
        }));
}
function rank({ kind, risk }: Charter): number {
    return kind === 'probe' ? afterCriteria : risks[risk];
}
/** What nothing has proved yet. Criteria that matter most come first, open questions last. */
export function planCharters(state: QaState, options: PlanOptions): readonly Charter[] {
    assertKnown(state, options.only);
    return state.specs
        .flatMap((spec) => chartersOf(state, spec, options))
        .toSorted((one, other) => rank(one) - rank(other));
}
