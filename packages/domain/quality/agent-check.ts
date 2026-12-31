import type {
    AgentManifest,
    CheckCard,
    CheckEvidence,
    CheckProblem,
    Json,
    Spec,
    Violation,
} from '@ade/contracts';
import { subjectsOf, type Subject } from './state.js';

const HIDDEN = ' (없거나, git이 무시하거나, 비밀이 들 수 있는 파일입니다)';
/** A file that a check quotes or was written after. */
export interface AgentFile {
    readonly digest: string;
    readonly text: string;
    readonly test: boolean;
}
export type AgentFiles = ReadonlyMap<string, AgentFile>;
export interface FoundSubject {
    readonly spec: Spec;
    readonly subject: Subject;
}

/** Only finished features may be judged. */
export function findSubject(specs: readonly Spec[], id: string): FoundSubject | undefined {
    for (const spec of specs) {
        const subject = subjectsOf(spec).find((item) => item.id === id);
        if (subject && spec.status === 'ready') return { spec, subject };
    }
    return undefined;
}
function plain(text: string): string {
    return text
        .normalize('NFC')
        .replaceAll(/[`*\\]/gu, '')
        .replaceAll(/\s+/gu, ' ')
        .trim();
}
function promises(subject: Subject): readonly string[] {
    return 'question' in subject ? [subject.question] : subject.expected;
}
function statements(subject: Subject): readonly string[] {
    if ('question' in subject) return [subject.question];
    return [subject.title, ...subject.given, ...subject.when, ...subject.expected];
}
function says(lines: readonly string[], quote: string): boolean {
    return lines.some((line) => plain(line).includes(plain(quote)));
}
function isImplementation(specs: readonly Spec[], file: string): boolean {
    return specs.some(({ code }) =>
        code.some((path) => {
            const folder = path.replace(/\/+$/u, '');
            return folder === '.' || file === folder || file.startsWith(folder + '/');
        })
    );
}

/** Why a quotation cannot tell what is right. */
export function evidenceProblem(
    { criterion, quote, file }: CheckEvidence,
    specs: readonly Spec[],
    files: AgentFiles
): string | undefined {
    const found = findSubject(specs, criterion);
    if (!found) return `${criterion}: ready 명세에 없는 조건입니다.`;
    if (file === undefined)
        return says(statements(found.subject), quote)
            ? undefined
            : `${criterion}: 인용한 문장을 이 조건에서 찾지 못했습니다: ${quote}`;
    const known = files.get(file);
    if (!known) return `${criterion}: 근거 파일을 읽을 수 없습니다: ${file}${HIDDEN}`;
    // What the code does cannot tell what it should do.
    if (!known.test && isImplementation(specs, file))
        return `${criterion}: 구현은 정답의 근거가 될 수 없습니다: ${file}`;
    return says([known.text], quote)
        ? undefined
        : `${criterion}: 인용한 문장을 ${file}에서 찾지 못했습니다: ${quote}`;
}
function promised(card: CheckCard, specs: readonly Spec[], id: string): boolean {
    const found = findSubject(specs, id);
    if (!found) return true;
    return card.evidence.some(
        ({ criterion, quote, file }) =>
            criterion === id && file === undefined && says(promises(found.subject), quote)
    );
}
function repeated(names: readonly string[]): readonly string[] {
    return [...new Set(names.filter((name, index) => names.indexOf(name) !== index))];
}

/** What a check still owes to one criterion that it covers. */
function owed(card: CheckCard, specs: readonly Spec[], id: string): readonly string[] {
    const checks = [
        [findSubject(specs, id) !== undefined, 'ready 명세에 없는 조건입니다.'],
        [promised(card, specs, id), '조건의 ‘기대’에서 그대로 인용한 근거가 없습니다.'],
        [
            card.rejects.some(({ breaks }) => breaks === id),
            '이 조건을 어기는 틀린 예시(rejects)가 없습니다.',
        ],
        [
            card.faults.some(({ breaks }) => breaks === id),
            '이 조건을 어기게 하는 결함(faults)이 없습니다.',
        ],
    ] as const;
    return checks.flatMap(([met, message]) => (met ? [] : [`${id}: ${message}`]));
}
/** Everything about a check that can be refused without running it. */
export function cardProblems(
    card: CheckCard,
    specs: readonly Spec[],
    files: AgentFiles
): readonly CheckProblem[] {
    const { covers, evidence, rejects, faults, reads } = card;
    const claims = [...evidence.map((item) => item.criterion), ...breaksOf(card)];
    const stray = [...new Set(claims)].filter((id) => !covers.includes(id));
    const names = [...card.accepts, ...rejects].map(({ name }) => name);
    const messages = [
        ...covers.flatMap((id) => owed(card, specs, id)),
        ...evidence.flatMap((item) => evidenceProblem(item, specs, files) ?? []),
        ...stray.map((id) => `${id}: covers에 없는 조건을 근거나 결함에 적었습니다.`),
        ...reads
            .filter((path) => !hasFile(files, path))
            .map((path) => `reads에 적은 파일을 읽을 수 없습니다: ${path}${HIDDEN}`),
        ...repeated(names).map((name) => `예시의 이름이 겹칩니다: ${name}`),
        ...repeated(faults.map(({ name }) => name)).map(
            (name) => `결함의 이름이 겹칩니다: ${name}`
        ),
    ];
    return messages.map((message) => ({ check: card.id, message }));
}
function breaksOf({ rejects, faults }: CheckCard): readonly string[] {
    return [...rejects, ...faults].map(({ breaks }) => breaks);
}
function hasFile(files: AgentFiles, path: string): boolean {
    const folder = path.replace(/\/+$/u, '') + '/';
    return files.has(path) || [...files.keys()].some((file) => file.startsWith(folder));
}

/** Names in `agent.json` that lead nowhere would hide a gap. */
export function manifestProblems(
    { excluded, defects }: AgentManifest,
    cards: readonly CheckCard[],
    specs: readonly Spec[]
): readonly CheckProblem[] {
    const covered = new Set(cards.flatMap(({ covers }) => covers));
    const known = new Set(cards.map(({ id }) => id));
    const messages = [
        ...excluded.flatMap(({ id }) => [
            ...(findSubject(specs, id)
                ? []
                : [`excluded에 ready 명세에 없는 조건이 있습니다: ${id}`]),
            ...(covered.has(id) ? [`excluded에 이미 검사가 있는 조건이 있습니다: ${id}`] : []),
        ]),
        ...defects.flatMap(({ check }) =>
            known.has(check) ? [] : [`defects에 없는 검사를 적었습니다: ${check}`]
        ),
        ...repeated(cards.map(({ id }) => id)).map((id) => `검사의 ID가 겹칩니다: ${id}`),
    ];
    return messages.map((message) => ({ check: 'agent.json', message }));
}

/** The same observation in shape, as if the page and the data had shown nothing. */
export function emptied(seen: Json): Json {
    if (Array.isArray(seen)) return [];
    if (typeof seen === 'object' && seen !== null)
        return Object.fromEntries(
            Object.entries(seen).map(([key, value]) => [key, emptied(value)])
        );
    if (typeof seen === 'string') return '';
    if (typeof seen === 'number') return 0;
    return typeof seen === 'boolean' ? false : null;
}
/** A crash or a complaint about something else does not count as having noticed a defect. */
export function notices(violations: readonly Violation[], criterion: string): boolean {
    return violations.some((violation) => violation.criterion === criterion);
}
/** A check may only speak of what it covers. */
export function strayViolation(
    { covers }: CheckCard,
    violations: readonly Violation[]
): string | undefined {
    return violations.find(({ criterion }) => !covers.includes(criterion))?.criterion;
}
