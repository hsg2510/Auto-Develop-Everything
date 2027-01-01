import type { ExploreFinding, ExploreReport } from '@ade/contracts';
import { chapter, code, plain } from './text.js';

const verdicts: Readonly<Record<ExploreReport['verdict'], string>> = {
    passed: '통과. 시도한 행동에서 위반을 찾지 못했다',
    failed: '실패. 재현된 버그가 있다',
    incomplete: '판정하지 못했다',
};
const stops: Readonly<Record<NonNullable<ExploreReport['stopReason']>, string>> = {
    TimeLimit: '정한 시간이 지났다',
    StepLimit: '정한 단계를 모두 썼다',
    FindingLimit: '위반이 많아 멈췄다',
    ProblemLimit: '확인을 막는 문제가 많아 멈췄다',
    Cancelled: '사용자가 멈췄다',
};
function findingOf(finding: ExploreFinding): readonly string[] {
    const { id, invariant, title, criterion, status, reason, start, actions } = finding;
    const { expected, actual, capture } = finding;
    const steps = actions.map(
        (action, index) =>
            `${String(index + 2)}. ${plain(action.title ?? action.id)}: ${code(JSON.stringify(action.steps))}`
    );
    return [
        '',
        `### ${id} ${plain(title)}`,
        '',
        `- 불변조건: ${code(invariant)}`,
        ...(criterion === null ? [] : [`- 인수 조건: ${code(criterion)}`]),
        `- 상태: ${status === 'reproduced' ? '새 브라우저에서 재현됨' : '의심. 재현되지 않음'}`,
        ...(reason === null ? [] : [`- 이유: ${plain(reason)}`]),
        `- 기대: ${plain(expected)}`,
        `- 실제: ${plain(actual)}`,
        ...(capture === null ? [] : [`- 화면: [${capture}](${capture})`]),
        '',
        `1. ${code(start)} 열기`,
        ...steps,
    ];
}
export function renderExploration(report: ExploreReport): string {
    const { origin, runId, seed, verdict, stopReason, visits, performed, unavailable } = report;
    const rows = report.screens.map(
        ({ screen, tried, untried }) =>
            `| ${plain(screen)} | ${String(tried)} | ${String(untried)} |`
    );
    return [
        `# 브라우저 자율 탐색: ${plain(origin)}`,
        '',
        `- 판정: ${verdicts[verdict]}`,
        `- 끝난 이유: ${stopReason === null ? '새로 시도할 행동이 없다' : stops[stopReason]}`,
        `- 실행 ID: ${code(runId)}`,
        `- 씨앗: ${code(String(seed))}`,
        `- 방문 ${String(visits)}번, 실행한 행동 ${String(performed)}번, 실행하지 못한 행동 ${String(unavailable)}번`,
        ...chapter('찾은 위반', report.findings.flatMap((finding) => findingOf(finding)).slice(1)),
        ...chapter(
            '확인을 막은 문제',
            report.problems.map((problem) => `- ${plain(problem)}`)
        ),
        ...chapter(
            '화면',
            rows.length === 0
                ? []
                : ['| 상태 | 시도한 행동 | 남은 행동 |', '| --- | --- | --- |', ...rows]
        ),
        '',
    ].join('\n');
}
