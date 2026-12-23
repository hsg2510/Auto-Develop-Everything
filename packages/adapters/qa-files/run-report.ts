import type { Bug, QaOutcome, QaReport, QaResult } from '@ade/contracts';
import { chapter, code, plain } from './text.js';
import { resultNames, severityNames, statusNames } from './wording.js';

const kinds: Readonly<Record<QaOutcome['kind'], string>> = {
    criterion: '인수 조건',
    probe: 'QA 확인 항목',
    retest: '버그 재확인',
};
const stops: Readonly<Record<NonNullable<QaReport['stopReason']>, string>> = {
    TimeLimit: '정한 시간이 지나 중간에 멈췄다',
    Cancelled: '사용자가 멈췄다',
    ModelUnavailable: 'AI가 답하지 않아 일부를 확인하지 못했다',
};
const results: readonly QaResult[] = ['passed', 'bug', 'suspected', 'blocked', 'skipped'];

function rowOf(cells: readonly string[]): string {
    return `| ${cells.join(' | ')} |`;
}
function table(head: readonly string[], rows: readonly (readonly string[])[]): readonly string[] {
    return [rowOf(head), rowOf(head.map(() => '---')), ...rows.map((row) => rowOf(row))];
}
function captureLink({ capture }: QaOutcome): string {
    // Any other name could lead out of the folder of the run.
    if (capture === null || !/^[\w-]+\.(?:webp|png)$/u.test(capture)) return '';
    return `[화면](${capture})`;
}
function summary(report: QaReport): readonly string[] {
    const { runId, ai, startedAt, finishedAt, stopReason, gate } = report;
    const seconds = Math.max(0, Math.round((finishedAt - startedAt) / 1000));
    const time = `${String(Math.floor(seconds / 60))}분 ${String(seconds % 60)}초`;
    const { length } = gate.blockers;
    return [
        `- 실행 ID: ${code(runId)}`,
        `- 걸린 시간: ${time}`,
        `- AI: ${ai ? '사용했다' : '사용하지 않았다'}`,
        ...(stopReason === null ? [] : [`- 중단: ${stops[stopReason]}`]),
        `- 완료 판정: ${gate.ready ? '통과' : `남은 일이 ${String(length)}개 있다`}`,
    ];
}
function counts({ outcomes }: QaReport): readonly string[] {
    const rows = results.map((result) => {
        const { length } = outcomes.filter((outcome) => outcome.result === result);
        return [resultNames[result], String(length)];
    });
    return table(['결과', '개수'], rows);
}
function outcomeRow(outcome: QaOutcome): readonly string[] {
    const { id, kind, title, result, reason } = outcome;
    const words = [plain(title), kinds[kind], resultNames[result], plain(reason ?? '')];
    return [code(id), ...words, captureLink(outcome)];
}
function suspicion(outcome: QaOutcome): string {
    const { id, title, reason } = outcome;
    const shown = captureLink(outcome);
    const words = `- ${code(id)} ${plain(title)}: ${plain(reason ?? '') || '이유를 적지 않았다'}`;
    return shown === '' ? words : `${words} ${shown}`;
}

function bugLine({ id, title, severity, status }: Bug, link: string | undefined): string {
    const name = link === undefined ? code(`docs/qa/bugs/${id}.md`) : `[${id}](${link})`;
    return `- ${name} ${plain(title)} (${severityNames[severity]}, ${statusNames[status]})`;
}

/** `linkOf` returns the address of a bug report, or undefined when it is not within reach. */
export function renderRun(report: QaReport, linkOf: (id: string) => string | undefined): string {
    const { origin, outcomes, bugs, gate } = report;
    const heads = ['ID', '제목', '종류', '결과', '설명', '캡처'];
    const suspected = outcomes.filter(({ result }) => result === 'suspected');
    const rows = outcomes.map((outcome) => outcomeRow(outcome));
    return [
        `# QA 결과: ${plain(origin)}`,
        '',
        ...summary(report),
        ...chapter('요약', counts(report)),
        ...chapter('확인한 항목', rows.length === 0 ? [] : table(heads, rows)),
        ...chapter(
            '버그',
            bugs.map((bug) => bugLine(bug, linkOf(bug.id)))
        ),
        ...chapter(
            '사람이 판단할 항목',
            suspected.map((outcome) => suspicion(outcome))
        ),
        ...chapter(
            '남은 일',
            gate.blockers.map(({ id, message }) => `- ${code(id)} ${plain(message)}`)
        ),
        '',
    ].join('\n');
}
