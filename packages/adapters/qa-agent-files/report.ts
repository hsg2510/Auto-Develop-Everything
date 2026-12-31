import type { AgentOutcome, AgentReport } from '@ade/contracts';

const results: Readonly<Record<AgentOutcome['result'], string>> = {
    passed: '통과',
    failed: '실패',
    stale: '오래됨',
    unverified: '미검증',
    blocked: '실행 못 함',
    skipped: '건너뜀',
};
const verdicts: Readonly<Record<AgentReport['verdict'], string>> = {
    passed: '통과',
    failed: '실패',
    incomplete: '확인이 끝나지 않음',
};
/** Texts of the service must not become a part of the document. */
function inline(text: string): string {
    return text.replaceAll(/\s+/gu, ' ').replaceAll(/[\\`*_<>|[\]]/gu, String.raw`\$&`);
}
function outcome(item: AgentOutcome): readonly string[] {
    const { check, title, covers, result, reason, violations, signals, renewed, capture } = item;
    return [
        '',
        `### ${results[result]} · ${check}`,
        '',
        inline(title),
        '',
        `- 조건: ${covers.join(', ')}`,
        ...(reason === null ? [] : [`- 이유: ${inline(reason)}`]),
        ...(renewed ? ['- 구현이 바뀌어 결함 검출을 다시 확인했다.'] : []),
        ...violations.map(
            ({ criterion, expected, actual }) =>
                `- ${criterion}: 기대 ${inline(expected)} / 실제 ${inline(actual)}`
        ),
        ...signals.map(({ kind, detail }) => `- ${kind}: ${inline(detail)}`),
        ...(capture === null ? [] : [`- 화면: [${capture}](${capture})`]),
    ];
}
function ids(name: string, list: readonly string[]): string {
    return `- ${name} ${String(list.length)}건${list.length === 0 ? '' : ': ' + list.join(', ')}`;
}
export function renderReport(report: AgentReport): string {
    const { runId, agent, origin, verdict, partial, coverage, outcomes, stopReason } = report;
    return [
        `# 전용 QA — ${verdicts[verdict]}`,
        '',
        `- 실행: ${runId}`,
        `- 대상: ${origin}`,
        `- 검사 버전: ${agent}`,
        ...(partial ? ['- 일부 검사만 실행했다. 판정은 실행한 검사에만 해당한다.'] : []),
        ...(stopReason === null ? [] : [`- 중단: ${stopReason}`]),
        '',
        '## 조건',
        '',
        ids('전용 검사가 있는 조건', coverage.checked),
        ids('테스트 제목으로만 확인한 조건(이 실행에서는 돌리지 않음)', coverage.tested),
        ids('이유를 적고 제외한 조건', coverage.excluded),
        ids('아무도 확인하지 않는 조건', coverage.uncovered),
        '',
        '## 검사',
        ...outcomes.flatMap((item) => outcome(item)),
        '',
    ].join('\n');
}
