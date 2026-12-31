import type { Criterion, SourceFact, Spec } from '@ade/contracts';
import type { AgentBrief } from '@ade/ports';

const MOST = 400;
const risks = { high: '높음', normal: '보통', low: '낮음' } as const;

function list(title: string, lines: readonly string[]): readonly string[] {
    if (lines.length === 0) return [];
    const more = lines.length - MOST;
    const rest = more > 0 ? [`- 그 밖에 ${String(more)}건. brief/facts.json에 모두 있다.`] : [];
    return ['', title, '', ...lines.slice(0, MOST).map((line) => '- ' + line), ...rest];
}
/** What has to be done for a criterion now. */
function standing(id: string, { coverage, changes }: AgentBrief): string {
    if (coverage.uncovered.includes(id)) return '**검사 없음**';
    if (coverage.excluded.includes(id)) return '제외함';
    if (coverage.tested.includes(id)) return '기존 테스트만 있음';
    return changes.rewrite.length > 0 ? '검사 있음(변경 목록 확인)' : '검사 있음';
}
function criterion(item: Criterion, brief: AgentBrief): readonly string[] {
    const { id, title, given, when, expected, risk, check } = item;
    const rows = [
        ['전제', given],
        ['조작', when],
        ['기대', expected],
    ] as const;
    return [
        '',
        `### ${id} ${title}`,
        '',
        `- 상태: ${standing(id, brief)} · 위험: ${risks[risk]} · 검증: ${check}`,
        ...rows.flatMap(([name, lines]) => lines.map((line) => `- ${name}: ${line}`)),
    ];
}
function feature(spec: Spec, brief: AgentBrief): readonly string[] {
    const { id, title, file, route, roles, code, purpose } = spec;
    return [
        '',
        `## ${id} ${title}`,
        '',
        purpose,
        '',
        `- 명세: ${file}`,
        `- 화면: ${route ?? '없음(전용 검사 대상이 아님)'} · 역할: ${roles.join(', ')}`,
        `- 구현: ${code.join(', ')}`,
        ...spec.preconditions.map((line) => `- 선행 조건: ${line}`),
        ...spec.exclusions.map((line) => `- 범위 밖: ${line}`),
        ...spec.fields.map(
            (rule) =>
                `- 입력 ‘${rule.name}’: ${rule.kind}. 허용 ${rule.accepts}. 거부 ${rule.rejects}`
        ),
        ...(route === null ? [] : spec.criteria.flatMap((item) => criterion(item, brief))),
        ...spec.probes.map(
            (probe) => `- ${probe.id} (${standing(probe.id, brief)}): ${probe.question}`
        ),
    ];
}
function describe(fact: SourceFact): string {
    const where = `${fact.place.file}:${String(fact.place.line)}`;
    if (fact.kind === 'endpoint') return `${fact.method} ${fact.path} — ${where}`;
    if (fact.kind === 'route') return `${fact.path} — ${where}`;
    if (fact.kind === 'control') return `${fact.role} ‘${fact.name ?? '(계산된 이름)'}’ — ${where}`;
    return where;
}
function facts({ facts: all }: AgentBrief, kind: SourceFact['kind']): readonly string[] {
    return all.filter((fact) => fact.kind === kind).map((fact) => describe(fact));
}

function todo({ uncovered, rewrite, reprove, remove }: AgentBrief['changes']): readonly string[] {
    return [
        ...list('검사가 없는 조건', uncovered),
        ...list('명세가 바뀌어 다시 작성할 검사', rewrite),
        ...list('구현이 바뀌어 다시 입증할 검사', reprove),
        ...list('명세에서 사라져 지울 검사', remove),
    ];
}
/** Everything that an author should read before the code itself. */
export function renderBrief(project: string, brief: AgentBrief): string {
    const { specs, changes, testFiles, tests } = brief;
    const ready = specs.filter(({ status }) => status === 'ready');
    return [
        '# 전용 QA agent 작성 자료',
        '',
        `프로젝트: ${project}`,
        '',
        '작성 방법은 같은 폴더의 GUIDE.md에 있다. 이 문서는 `ade qa setup`과 `ade qa sync`가 다시 쓴다.',
        '',
        '## 지금 할 일',
        ...todo(changes),
        ...ready.flatMap((spec) => feature(spec, brief)),
        '',
        '## 코드에서 찾은 것',
        ...list('API 경로', facts(brief, 'endpoint')),
        ...list('화면 경로', facts(brief, 'route')),
        ...list('컨트롤', facts(brief, 'control')),
        '',
        '## 기존 테스트',
        ...list('테스트 파일. 확인된 예시의 근거로 쓸 수 있다', testFiles),
        ...list(
            '조건의 ID를 적은 테스트',
            tests.map(({ ids, file, line }) => `${ids.join(' ')} — ${file}:${String(line)}`)
        ),
        '',
    ].join('\n');
}
