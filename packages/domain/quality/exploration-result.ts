import type { Breach, ExploreReport, QaSignal } from '@ade/contracts';

/** What the browser has noticed by itself and what no service may do. */
export function signalBreaches(signals: readonly QaSignal[]): readonly Breach[] {
    return signals.flatMap(({ kind, detail }): readonly Breach[] => {
        if (kind === 'write-blocked') return [];
        const expected =
            kind === 'page-error'
                ? '화면에서 스크립트 오류가 나지 않는다.'
                : '서버가 500번대 오류로 응답하지 않는다.';
        return [{ invariant: kind, expected, actual: detail }];
    });
}
/** A run that could not find out is never taken for a run in which everything was fine. */
export function exploreVerdict({
    findings,
    problems,
    performed,
    stopReason,
}: Pick<
    ExploreReport,
    'findings' | 'problems' | 'performed' | 'stopReason'
>): ExploreReport['verdict'] {
    if (findings.some(({ status }) => status === 'reproduced')) return 'failed';
    const unclear = findings.length > 0 || problems.length > 0 || performed === 0;
    const cut = stopReason === 'Cancelled' || stopReason === 'TimeLimit';
    return unclear || cut ? 'incomplete' : 'passed';
}
