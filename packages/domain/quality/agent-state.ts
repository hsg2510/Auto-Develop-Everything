import type {
    AgentCoverage,
    AgentManifest,
    AgentOutcome,
    AgentVerdict,
    CheckBasis,
    CheckCard,
    RegisteredCheck,
    Registration,
    Spec,
    TestCase,
} from '@ade/contracts';
import { evidenceProblem, findSubject, type AgentFiles } from './agent-check.js';
import { statementDigest } from './digest.js';
import { subjectsOf, tested, usable } from './state.js';

function under(path: string, file: string): boolean {
    return file === path || file.startsWith(path.replace(/\/+$/u, '') + '/');
}
/** Files that a check depends on, as far as they can be read. */
export function pathsOf({ reads, evidence }: CheckCard): readonly string[] {
    return [...new Set([...reads, ...evidence.flatMap(({ file }) => file ?? [])])];
}
/** State of the documents and the code for which a proof is valid. */
export function basisOf(card: CheckCard, specs: readonly Spec[], files: AgentFiles): CheckBasis {
    const found = card.covers.flatMap((id) => findSubject(specs, id) ?? []);
    const paths = pathsOf(card);
    const own = [...files].filter(([file]) => paths.some((path) => under(path, file)));
    return {
        statements: Object.fromEntries(
            found.map(({ spec, subject }) => [subject.id, statementDigest(spec, subject)])
        ),
        code: Object.fromEntries(found.map(({ spec }) => [spec.id, spec.codeDigest])),
        files: Object.fromEntries(own.map(([file, { digest }]) => [file, digest])),
    };
}
function equal(
    one: Readonly<Record<string, string>>,
    other: Readonly<Record<string, string>>
): boolean {
    const keys = Object.keys(one);
    return (
        keys.length === Object.keys(other).length && keys.every((key) => one[key] === other[key])
    );
}

/**
 * fresh: nothing has changed. reprove: only the code has, so a new proof is enough. rewrite: the
 * documents ask for something else. remove: they ask for nothing of it any more.
 */
export type Freshness = 'fresh' | 'reprove' | 'rewrite' | 'remove';
export function freshnessOf(
    { card, basis, proof }: RegisteredCheck,
    specs: readonly Spec[],
    files: AgentFiles
): Freshness {
    const left = card.covers.filter((id) => findSubject(specs, id));
    if (left.length === 0) return 'remove';
    const now = basisOf(card, specs, files);
    if (left.length < card.covers.length || !equal(basis.statements, now.statements))
        return 'rewrite';
    if (card.evidence.some((item) => evidenceProblem(item, specs, files) !== undefined))
        return 'rewrite';
    const same = equal(basis.code, now.code) && equal(basis.files, now.files);
    return same && proof === 'proven' ? 'fresh' : 'reprove';
}

/** Who watches the criteria that have a screen. */
export function coverageOf(
    { specs, tests }: { readonly specs: readonly Spec[]; readonly tests: readonly TestCase[] },
    cards: readonly CheckCard[],
    { excluded }: Pick<AgentManifest, 'excluded'>,
    e2e = false
): AgentCoverage {
    const covered = new Set(cards.flatMap(({ covers }) => covers));
    const left = new Set(excluded.map(({ id }) => id));
    const kinds = Map.groupBy(
        specs.filter((spec) => usable(spec)).flatMap((spec) => subjectsOf(spec)),
        (subject): keyof AgentCoverage => {
            if (covered.has(subject.id)) return 'checked';
            if (e2e && 'check' in subject && subject.check === 'e2e')
                return tested(subject, tests) ? 'tested' : 'uncovered';
            if (left.has(subject.id)) return 'excluded';
            if (e2e && ('question' in subject || subject.check === 'qa')) return 'deferred';
            return 'expected' in subject && tested(subject, tests) ? 'tested' : 'uncovered';
        }
    );
    const of = (kind: keyof AgentCoverage) => (kinds.get(kind) ?? []).map(({ id }) => id);
    return {
        checked: of('checked'),
        tested: of('tested'),
        excluded: of('excluded'),
        uncovered: of('uncovered'),
        ...(e2e ? { deferred: of('deferred') } : {}),
    };
}
/** Criteria that the version in use watches and the new one would silently give up. */
export function lostCoverage(
    current: Registration | undefined,
    cards: readonly CheckCard[],
    { excluded }: Pick<AgentManifest, 'excluded'>,
    specs: readonly Spec[]
): readonly string[] {
    const kept = new Set([
        ...cards.flatMap(({ covers }) => covers),
        ...excluded.map(({ id }) => id),
    ]);
    const before = current?.checks.flatMap(({ card }) => card.covers) ?? [];
    return [...new Set<string>(before)].filter(
        (id) => !kept.has(id) && findSubject(specs, id) !== undefined
    );
}

/** Nothing but a full set of passed checks may look like success. */
export function verdictOf(
    outcomes: readonly Pick<AgentOutcome, 'result'>[],
    { uncovered }: Pick<AgentCoverage, 'uncovered'>,
    partial: boolean
): AgentVerdict {
    if (outcomes.some(({ result }) => result === 'failed')) return 'failed';
    const all = outcomes.length > 0 && outcomes.every(({ result }) => result === 'passed');
    return all && (partial || uncovered.length === 0) ? 'passed' : 'incomplete';
}
