import type { Spec, SpecProblem } from '@ade/contracts';
import { readCriterion, readProbes, type Feature } from './criteria.js';
import { readFieldRules } from './fields.js';
import { readFront, type Complain, type Front } from './front.js';
import {
    entriesOf,
    readable,
    readMarkdown,
    sectionsOf,
    splitLines,
    type Section,
} from './markdown.js';
import { splitTables } from './table.js';
import { short } from './text.js';
import { vagueWords } from './vague.js';

export interface Named {
    readonly id: string;
    readonly line: number;
}
/** One document on its own. Other documents and the code are not known yet. */
export interface Draft {
    readonly file: string;
    readonly feature: Named | undefined;
    readonly subjects: readonly Named[];
    readonly codeLine: number;
    /** Undefined when the front matter is unusable. */
    readonly spec: Omit<Spec, 'codeDigest'> | undefined;
    readonly problems: readonly SpecProblem[];
    /** What a writer should improve. The document can be used as it is. */
    readonly warnings: readonly SpecProblem[];
}
type Body = Pick<
    Spec,
    'purpose' | 'exclusions' | 'preconditions' | 'criteria' | 'fields' | 'probes' | 'unknowns'
>;

const headings = [
    '목적',
    '범위 밖',
    '선행 조건',
    '인수 조건',
    '입력 규칙',
    'QA 확인 항목',
    '결정되지 않은 것',
] as const;
type Heading = (typeof headings)[number];
/** The purpose decides nothing, and an open question cannot be exact yet. */
const loose: ReadonlySet<Heading> = new Set<Heading>(['목적', '결정되지 않은 것']);
interface Chapter extends Section {
    readonly parts: readonly Section[];
}
type Chapters = ReadonlyMap<Heading, Chapter>;

/** Checks the outline and puts the criteria below their chapter. */
class Outline {
    readonly #chapters = new Map<Heading, Chapter & { readonly parts: Section[] }>();
    // Content below an unknown heading is not reported again.
    #open: Heading | 'unknown' | undefined;
    constructor(private readonly complain: Complain) {}
    chapters(sections: readonly Section[]): Chapters {
        for (const section of sections) this.#add(section);
        return this.#chapters;
    }
    #add(section: Section): void {
        const { level, number, text } = section;
        const title = readable(text);
        if (level === 1 && this.#open === undefined) return;
        if (level === 2) this.#start(section, title);
        else if (level === 3 && this.#open === '인수 조건')
            this.#chapters.get(this.#open)?.parts.push(section);
        else if (this.#open !== 'unknown')
            this.complain(
                number,
                `쓸 수 없는 제목입니다: ‘${short(title)}’. ###는 인수 조건 아래에만 쓰세요.`
            );
    }
    #start(section: Section, title: string): void {
        const { number } = section;
        const heading = headings.find((item) => item === title);
        const last = [...this.#chapters.keys()].at(-1);
        this.#open = heading ?? 'unknown';
        if (heading === undefined)
            this.complain(
                number,
                `쓸 수 없는 제목입니다: ‘${short(title)}’. ${headings.join(', ')}만 쓰세요.`
            );
        else if (this.#chapters.has(heading)) {
            this.#open = 'unknown';
            this.complain(number, `‘${heading}’을 한 번만 쓰세요.`);
        } else {
            this.#chapters.set(heading, { ...section, parts: [] });
            if (last !== undefined && headings.indexOf(last) > headings.indexOf(heading))
                this.complain(number, `‘${heading}’을 ‘${last}’보다 앞에 쓰세요.`);
        }
    }
}

function textsOf(chapter: Section | undefined, complain?: Complain): readonly string[] {
    return entriesOf(chapter?.lines ?? []).map(({ number, text, listed }) => {
        if (!listed) complain?.(number, '이 내용은 ‘- ’로 시작하는 목록으로 적으세요.');
        return readable(text);
    });
}
function warnOfWords(chapters: Chapters, warn: Complain): void {
    for (const [heading, { lines, parts }] of chapters) {
        if (loose.has(heading)) continue;
        for (const section of [{ lines }, ...parts]) {
            const { rows, rest } = splitTables(section.lines);
            const title = 'text' in section ? [section] : [];
            // Quoted text may be wrapped, so entries are read as a whole.
            for (const line of [...title, ...entriesOf(rest), ...rows])
                for (const message of vagueWords(line)) warn(line.number, message);
        }
    }
}
function readBody(chapters: Chapters, feature: Feature, complain: Complain, warn: Complain): Body {
    const criteria = chapters.get('인수 조건');
    const fields = chapters.get('입력 규칙');
    const probes = chapters.get('QA 확인 항목');
    const purpose = textsOf(chapters.get('목적')).join(' ');
    if (purpose === '')
        complain(
            chapters.get('목적')?.number ?? 1,
            '‘## 목적’에 누가 왜 쓰는 기능인지 한두 문장으로 적으세요.'
        );
    if (criteria === undefined) complain(1, '‘## 인수 조건’에 지켜져야 하는 동작을 적으세요.');
    for (const { number } of entriesOf(criteria?.lines ?? []))
        complain(number, '인수 조건은 ‘### ID 제목’ 아래에 적으세요.');
    return {
        purpose,
        exclusions: textsOf(chapters.get('범위 밖'), complain),
        preconditions: textsOf(chapters.get('선행 조건'), complain),
        criteria: criteria?.parts.map((part) => readCriterion(part, feature, complain, warn)) ?? [],
        fields: fields ? readFieldRules(fields, complain) : [],
        probes: probes ? readProbes(probes, feature, complain) : [],
        unknowns: textsOf(chapters.get('결정되지 않은 것')),
    };
}
function complete(file: string, front: Front, body: Body): Draft['spec'] {
    const { id, title, status, route, roles, code } = front;
    if (id === undefined || title === undefined || status === undefined) return undefined;
    if (route === undefined || roles === undefined || code === undefined) return undefined;
    return { id, title, status, file, route, roles, code, ...body };
}

/** Collects messages about one document. */
function collector(file: string): { readonly found: SpecProblem[]; readonly add: Complain } {
    const found: SpecProblem[] = [];
    return { found, add: (line, message) => found.push({ file, line, message }) };
}

export function readSpec(file: string, source: string): Draft {
    const { found: problems, add: complain } = collector(file);
    const { found: warnings, add: warn } = collector(file);
    const lines = splitLines(source);
    const front = readFront(lines, complain);
    const notes = { file, problems, warnings };
    if (!front) return { ...notes, feature: undefined, subjects: [], codeLine: 1, spec: undefined };
    const chapters = new Outline(complain).chapters(
        sectionsOf(readMarkdown(lines, front.end).lines)
    );
    // An unusable address is a mistake of its own and does not make the feature invisible.
    const feature = { id: front.id, visible: front.route !== null };
    const body = readBody(chapters, feature, complain, warn);
    warnOfWords(chapters, warn);
    const { criteria, probes } = body;
    const chapter = chapters.get('인수 조건');
    if (front.status === 'ready' && chapter?.parts.length === 0)
        complain(chapter.number, 'ready인 명세에는 인수 조건을 하나 이상 적으세요.');
    return {
        ...notes,
        // Nobody works on a feature that was removed.
        warnings: front.status === 'retired' ? [] : warnings,
        feature: front.id === undefined ? undefined : { id: front.id, line: front.lineOf('id') },
        subjects: [...criteria, ...probes].filter(({ id }) => id !== ''),
        codeLine: front.lineOf('code'),
        spec: complete(file, front, body),
    };
}
