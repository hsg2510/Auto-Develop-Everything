import { criterionIdSchema, probeIdSchema, type Criterion, type Probe } from '@ade/contracts';
import { readCases } from './cases.js';
import type { Complain } from './front.js';
import { entriesOf, readable, type Line, type Section } from './markdown.js';
import { splitTables } from './table.js';
import { short } from './text.js';

/** What the front matter says about every criterion and question. */
export interface Feature {
    /** Undefined when the front matter itself is wrong, so that one mistake is reported once. */
    readonly id: string | undefined;
    readonly visible: boolean;
}

const checks: readonly Criterion['check'][] = ['unit', 'e2e', 'qa'];
const risks: ReadonlyMap<string, Criterion['risk']> = new Map([
    ['높음', 'high'],
    ['보통', 'normal'],
    ['낮음', 'low'],
]);
const labels = ['검증', '위험', '전제', '조작', '기대'];
interface Field {
    readonly number: number;
    readonly label: string;
    readonly value: string;
}

/** `TODO-ADD-01` belongs to `TODO-ADD`, neither to `TODO` nor to `TODO-ADD-MANY`. */
function belongs(id: string, feature: string | undefined, mark: '' | 'Q'): boolean {
    if (feature === undefined) return true;
    const number = id.startsWith(`${feature}-${mark}`) ? id.slice(feature.length + 1) : '';
    return mark === 'Q' ? /^Q\d+$/u.test(number) : /^\d+$/u.test(number);
}

function readFields(lines: readonly Line[], complain: Complain): readonly Field[] {
    return entriesOf(lines).flatMap(({ number, text, listed }): readonly Field[] => {
        const [, name = '', rest = ''] = /^([^:：]*)[:：](.*)$/su.exec(text) ?? [];
        const label = name.trim();
        const value = readable(rest);
        if (!listed || !labels.includes(label)) {
            const start = short(label === '' ? text : label, 20);
            const hint = `‘- 기대: …’처럼 ${labels.join(', ')} 중 하나로 시작하는 목록으로 적으세요.`;
            complain(number, `인수 조건에서 읽을 수 없는 내용입니다: ‘${start}’. ${hint}`);
            return [];
        }
        if (value === '') complain(number, `‘${label}’의 내용을 적으세요.`);
        return value === '' ? [] : [{ number, label, value }];
    });
}

class CriterionReader {
    readonly #fields: readonly Field[];
    readonly #table: readonly Line[];
    constructor(
        private readonly section: Section,
        private readonly feature: Feature,
        private readonly complain: Complain,
        private readonly warn: Complain
    ) {
        const { rows, rest } = splitTables(section.lines);
        this.#table = rows;
        this.#fields = readFields(rest, complain);
    }
    read(): Criterion {
        const [, id = '', title = ''] = /^(\S*)\s*(.*)$/su.exec(this.section.text) ?? [];
        this.#checkHeading(id, title);
        const expected = [...this.#values('기대'), ...this.#cases()];
        if (expected.length === 0 && this.#table.length === 0)
            this.#lacks('기대', '조작한 뒤 참이어야 하는 사실을');
        return {
            id,
            title: readable(title),
            given: this.#values('전제'),
            when: this.#values('조작'),
            expected,
            check: this.#check(),
            risk: this.#risk(),
            byCase: this.#table.length > 0,
            line: this.section.number,
        };
    }
    #checkHeading(id: string, title: string): void {
        const { number } = this.section;
        const example = `${this.feature.id ?? 'TODO-ADD'}-01`;
        if (!criterionIdSchema.safeParse(id).success || title === '')
            this.complain(
                number,
                `인수 조건의 제목은 ‘### ${example} 한 문장 제목’ 형식으로 적으세요.`
            );
        else if (!belongs(id, this.feature.id, ''))
            this.complain(
                number,
                `‘${short(id)}’는 이 기능의 ID가 아닙니다. ${example}처럼 기능 ID 뒤에 번호만 붙이세요.`
            );
    }
    #values(label: string): readonly string[] {
        return this.#fields.filter((field) => field.label === label).map(({ value }) => value);
    }
    #cases(): readonly string[] {
        return this.#table.length === 0 ? [] : readCases(this.#table, this.complain, this.warn);
    }
    #single(label: string): Field | undefined {
        const [first, second] = this.#fields.filter((field) => field.label === label);
        if (second) this.complain(second.number, `‘${label}’은 조건마다 한 번만 적으세요.`);
        return first;
    }
    #lacks(label: string, what: string): void {
        // An empty entry has been reported already.
        const { lines, number } = this.section;
        const empty = entriesOf(lines).some(({ text }) => text.trimEnd() === `${label}:`);
        if (!empty) this.complain(number, `‘- ${label}:’에 ${what} 적으세요.`);
    }
    #check(): Criterion['check'] {
        const field = this.#single('검증');
        const check = checks.find((item) => item === field?.value);
        if (field === undefined) this.#lacks('검증', 'unit, e2e, qa 중 하나를');
        else if (check === undefined)
            this.complain(field.number, '‘검증’에는 unit, e2e, qa 중 하나만 적으세요.');
        else if (check === 'qa' && !this.feature.visible)
            this.complain(
                field.number,
                '화면이 없는 기능은 QA로 확인할 수 없습니다. route를 적거나 unit, e2e로 바꾸세요.'
            );
        const [row] = this.#table;
        // One visit shows one case. A pass would say nothing about the others.
        if (check === 'qa' && row !== undefined)
            this.complain(
                row.number,
                '결정표는 테스트로만 확인할 수 있습니다. unit, e2e로 바꾸거나 경우마다 조건을 나누세요.'
            );
        return check ?? 'qa';
    }
    #risk(): Criterion['risk'] {
        const field = this.#single('위험');
        const risk = risks.get(field?.value ?? '보통');
        if (field && risk === undefined)
            this.complain(field.number, '‘위험’에는 높음, 보통, 낮음 중 하나만 적으세요.');
        return risk ?? 'normal';
    }
}
/** Best effort for a wrong section, which is reported and never used. */
export function readCriterion(
    section: Section,
    feature: Feature,
    complain: Complain,
    warn: Complain
): Criterion {
    return new CriterionReader(section, feature, complain, warn).read();
}

export function readProbes(
    section: Section,
    feature: Feature,
    complain: Complain
): readonly Probe[] {
    const entries = entriesOf(section.lines);
    if (entries.length > 0 && !feature.visible)
        complain(
            section.number,
            '화면이 없는 기능은 QA로 확인할 수 없습니다. route를 적거나 이 항목을 지우세요.'
        );
    const example = `${feature.id ?? 'TODO-ADD'}-Q01`;
    return entries.flatMap(({ number, text, listed }): readonly Probe[] => {
        const [, id = '', rest = ''] = /^([^\s:：]*)\s*[:：](.*)$/su.exec(text) ?? [];
        const question = readable(rest);
        if (!listed || question === '' || !probeIdSchema.safeParse(id).success)
            complain(number, `QA 확인 항목은 ‘- ${example}: 질문’ 형식으로 적으세요.`);
        else if (!belongs(id, feature.id, 'Q'))
            complain(
                number,
                `‘${short(id)}’는 이 기능의 ID가 아닙니다. ${example}처럼 기능 ID 뒤에 번호만 붙이세요.`
            );
        return id === '' ? [] : [{ id, question, line: number }];
    });
}
