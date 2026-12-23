import { bugSchema, type Bug } from '@ade/contracts';
import { draftTest } from './draft.js';
import { readMarkdown, splitLines } from './markdown.js';
import { chapter, code, inertJson, plain } from './text.js';
import { oracleNames, sayCheck, sayStep, severityNames, statusNames } from './wording.js';

const dataHeading = '재현 데이터';
const captureLabel = '- 화면 캡처: ';

/** Every text stands behind words of this program, so it cannot begin a block of its own. */
function said(text: string): string {
    return plain(text) || '적지 않았다';
}
function overview(bug: Bug, captureLine: string | undefined): readonly string[] {
    return [
        `- 상태: ${statusNames[bug.status]}`,
        `- 심각도: ${severityNames[bug.severity]}`,
        `- 근거: ${oracleNames[bug.oracle]}`,
        `- 기능: ${code(bug.specId)}`,
        `- 확인한 항목: ${code(bug.subjectId)}`,
        `- 시작 화면: ${code(bug.start)}`,
        `- 역할: ${code(bug.role)}`,
        ...(captureLine === undefined ? [] : [captureLine]),
    ];
}
function placeholders({ role, ...bug }: Bug): readonly string[] {
    const texts = JSON.stringify(bug);
    const notes = [
        ...(texts.includes('{{unique}}')
            ? ['`{{unique}}`는 실행할 때마다 달라지는 글자다. 아무 글자나 넣되 매번 바꾼다.']
            : []),
        ...(/\{\{account\.(?:id|secret)\}\}/u.test(texts)
            ? [
                  `\`{{account.id}}\`와 \`{{account.secret}}\`은 ${code(role)} 역할의 시험용 계정이다.`,
              ]
            : []),
    ];
    return notes.length === 0 ? [] : ['', notes.join(' ')];
}
function instructions({ id, testLevel, testReason }: Bug): readonly string[] {
    const kind = testLevel === 'unit' ? '단위 테스트' : 'e2e 테스트';
    const use =
        testLevel === 'unit'
            ? '아래 초안은 화면에서 재현을 확인할 때만 쓴다.'
            : '아래 초안을 프로젝트의 테스트 폴더, 도우미, 이름 규칙에 맞춰 고쳐 쓴다.';
    return [
        `1. ${kind}로 만든다. ${use} 이유: ${said(testReason)}`,
        `2. 테스트 제목에 \`${id}\`를 넣는다. \`ade qa\`는 이 ID로 테스트를 찾는다.`,
        '3. 코드를 고치기 전에 실행해서 이 버그 때문에 실패하는지 확인한다.',
        '4. 코드를 고치고 테스트가 통과하는지 확인한다. 테스트의 기대값은 바꾸지 않는다.',
        `5. \`ade qa run <주소> --only ${id}\`로 더는 재현되지 않는지 확인한다.`,
    ];
}
// No line of the content can end the block, because every text stands inside of a literal.
function block(info: string, content: string): readonly string[] {
    return ['', '```' + info, content, '```'];
}
function writeReport(bug: Bug, captureLine: string | undefined): string {
    const start = `${code(bug.start)} 화면을 연다`;
    const steps = [start, ...bug.steps.map((step) => sayStep(step))];
    return [
        `# ${bug.id} ${plain(bug.title)}`,
        '',
        '이 파일은 `ade qa`가 쓰고 상태도 `ade qa`가 관리한다. 손으로 고치지 않는다.',
        '',
        ...overview(bug, captureLine),
        ...chapter('재현 절차', [
            ...steps.map((step, index) => `${String(index + 1)}. ${step}.`),
            ...placeholders(bug),
        ]),
        ...chapter('기대와 실제', [
            `- 기대: ${said(bug.expected)}`,
            `- 실제: ${said(bug.actual)}`,
            `- 고친 뒤 참이어야 하는 조건: ${sayCheck(bug.check)}`,
        ]),
        ...chapter('회귀 테스트', instructions(bug)),
        ...block('ts', draftTest(bug).trimEnd()),
        ...chapter(dataHeading, ['`ade qa`가 이 데이터로 버그를 다시 확인한다.']),
        ...block('json', inertJson(bug)),
        '',
    ].join('\n');
}
/** The line of an earlier report. Its capture is the last one that shows the bug. */
function oldCapture(report: string | undefined): string | undefined {
    const lines = splitLines(report ?? '');
    const end = lines.findIndex((line) => line.startsWith('## '));
    return lines.slice(0, Math.max(end, 0)).find((line) => line.startsWith(captureLabel));
}
export function renderBug(bug: Bug, capture?: string, old?: string): string {
    const line =
        capture === undefined || capture === ''
            ? oldCapture(old)
            : `${captureLabel}${code(capture)} (ade 데이터 폴더 안)`;
    return writeReport(bug, line);
}

export type ReadBug = { readonly bug: Bug } | { readonly line: number; readonly message: string };
const restore = '버전 관리에서 이전 내용으로 되돌리세요.';

function parse(json: string): unknown {
    try {
        return JSON.parse(json);
    } catch {
        return undefined;
    }
}
/** Reads the last block only. Everything above is written for people and may have been changed. */
export function readBug(id: string, report: string): ReadBug {
    const lines = splitLines(report);
    const heading = lines.findLastIndex((line) => line.trimEnd() === `## ${dataHeading}`);
    const { blocks } = readMarkdown(lines, heading + 1);
    const block = heading === -1 ? undefined : blocks.find(({ info }) => info === 'json');
    if (!block)
        return {
            line: heading === -1 ? 1 : heading + 1,
            message: `버그 보고서에 ‘${dataHeading}’의 JSON 블록이 없습니다. ${restore}`,
        };
    const parsed = bugSchema.safeParse(parse(block.text));
    if (!parsed.success)
        return {
            line: block.number,
            message: `버그 보고서의 ‘${dataHeading}’를 읽을 수 없습니다. ${restore}`,
        };
    if (parsed.data.id !== id)
        return {
            line: block.number,
            message: `파일 이름과 ‘${dataHeading}’의 버그 ID가 다릅니다. ${restore}`,
        };
    return { bug: parsed.data };
}
