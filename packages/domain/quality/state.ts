import type { Bug, Criterion, Probe, QaLedger, Spec, SpecProblem, TestCase } from '@ade/contracts';

/** What the project says about itself and what QA has found out so far. */
export interface QaState {
    readonly specs: readonly Spec[];
    readonly problems: readonly SpecProblem[];
    /** Sentences that can be read in different ways. They keep nothing from being finished. */
    readonly warnings: readonly SpecProblem[];
    readonly tests: readonly TestCase[];
    readonly bugs: readonly Bug[];
    readonly ledger: QaLedger;
}
/** One thing that QA can confirm. */
export type Subject = Criterion | Probe;

/** Active tests whose title names the ID. */
export function testsNaming(id: string, tests: readonly TestCase[]): readonly TestCase[] {
    return tests.filter((test) => test.active && test.ids.includes(id));
}
/** A test of another level does not count, because it cannot show what the document asks for. */
export function tested(criterion: Criterion, tests: readonly TestCase[]): boolean {
    return testsNaming(criterion.id, tests).some(({ level }) => level === criterion.check);
}
export function subjectsOf({ criteria, probes }: Spec): readonly Subject[] {
    return [...criteria, ...probes];
}
/** Only a finished feature with a screen can be used. Tests alone prove the others. */
export function usable(spec: Spec): spec is Spec & { readonly route: string } {
    return spec.status === 'ready' && spec.route !== null;
}
/** Independent of the language of the computer, so that saved files keep their order. */
export function byText(one: string, other: string): number {
    if (one === other) return 0;
    return one < other ? -1 : 1;
}
/** Bugs that still matter. Those of a feature that was removed on purpose cannot be fixed. */
export function livingBugs({ specs, bugs }: QaState): readonly Bug[] {
    const retired = new Set(specs.filter(({ status }) => status === 'retired').map(({ id }) => id));
    return bugs.filter(({ specId }) => !retired.has(specId));
}
