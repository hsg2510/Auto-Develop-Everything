import type { QaCheck, QaCheckResult, QaConclusion, QaSignal } from '@ade/contracts';

export type Judgement =
    | { readonly kind: 'passed' }
    | { readonly kind: 'failed'; readonly check: QaCheck }
    | { readonly kind: 'suspected' | 'blocked'; readonly reason: string }
    /** The model contradicts what was measured. The objection is written for the model. */
    | { readonly kind: 'rejected'; readonly objection: string };

function rejected(...sentences: readonly string[]): Judgement {
    return { kind: 'rejected', objection: sentences.join(' ') };
}
function judgePass(checks: readonly QaCheck[], broken: readonly QaCheck[]): Judgement {
    if (checks.length === 0)
        return rejected(
            'You concluded "passed" without a check.',
            'Add at least one check that proves the expected result on the current page.'
        );
    if (broken.length > 0)
        return rejected(
            `You concluded "passed", but these checks do not hold: ${JSON.stringify(broken)}.`,
            'Correct a check that is wrong, go on if a step is missing, or conclude "failed".'
        );
    return { kind: 'passed' };
}
function judgeFailure(checks: readonly QaCheck[], broken: readonly QaCheck[]): Judgement {
    if (checks.length === 0)
        return {
            kind: 'suspected',
            reason: '문제가 의심되지만 판정할 검사 조건이 없습니다. 사람이 확인해야 합니다.',
        };
    const [check] = broken;
    if (check !== undefined) return { kind: 'failed', check };
    return rejected(
        `You concluded "failed", but all checks hold: ${JSON.stringify(checks)}.`,
        'Name a check that the document requires and that does not hold, or conclude "passed".'
    );
}
/** Decides by the measured checks alone. The verdict of the model only says what to compare. */
export function judge(
    { verdict, checks, actual }: QaConclusion,
    results: readonly QaCheckResult[],
    signals: readonly QaSignal[]
): Judgement {
    if (results.length !== checks.length)
        throw new Error('Check results do not match the conclusion');
    const broken = checks.filter((_, index) => results[index]?.held !== true);
    switch (verdict) {
        case 'passed': {
            return judgePass(checks, broken);
        }
        case 'blocked': {
            const reason = actual.trim() === '' ? '확인을 끝까지 진행하지 못했습니다.' : actual;
            return { kind: 'blocked', reason };
        }
        case 'failed': {
            if (signals.some(({ kind }) => kind === 'write-blocked'))
                return {
                    kind: 'blocked',
                    reason: '외부 서비스로 보내는 변경을 차단했기 때문에 이 실패는 믿을 수 없습니다.',
                };
            return judgeFailure(checks, broken);
        }
    }
}
