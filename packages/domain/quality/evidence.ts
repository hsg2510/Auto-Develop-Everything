import type { Charter, QaCheck, QaConclusion, QaStep } from '@ade/contracts';

/** Whether the steps leave the service alone, so that nothing can go wrong because of them. */
function onlyLooks(steps: readonly QaStep[]): boolean {
    return steps.every(({ kind }) => kind === 'remember');
}
/** Whether a step has remembered what the check compares. */
export function isBaseline(step: QaStep, check: QaCheck): boolean {
    if (step.kind !== 'remember' || check.kind !== 'same') return false;
    const [one, other] = [step.target, check.target];
    return one.role === other.role && one.name === other.name && one.inside === other.inside;
}
function comparisonProblem(check: QaCheck, steps: readonly QaStep[]): string | undefined {
    if (check.kind !== 'same') return undefined;
    const at = steps.findLastIndex((step) => isBaseline(step, check));
    const named = JSON.stringify(check.target);
    if (at === -1)
        return `The check "same" has nothing to compare with, because no remember step has looked at ${named}. Remember it with the same target before the steps that must not change it.`;
    if (onlyLooks(steps.slice(at + 1)))
        return `The check "same" proves nothing, because no step was done after ${named} was remembered. Do the steps that must not change it first.`;
    return undefined;
}
/**
 * Why the steps that were done cannot support a conclusion, whatever the page shows. Written for
 * the model. A check that holds without any use of the service would also hold when it is broken.
 */
export function unfoundedReason(
    { verdict, checks }: QaConclusion,
    { when }: Charter,
    steps: readonly QaStep[]
): string | undefined {
    if (verdict === 'blocked') return undefined;
    for (const check of checks) {
        const problem = comparisonProblem(check, steps);
        if (problem !== undefined) return problem;
    }
    if (verdict === 'passed' && when.length > 0 && onlyLooks(steps))
        return 'You concluded "passed", but none of the steps in "when" was done. Do them first, even if that only means to open the screen, and then check the result.';
    return undefined;
}
