import { featureIdSchema, id as roleSchema, screenPathSchema, type Spec } from '@ade/contracts';
import type { Line } from './markdown.js';
import { short } from './text.js';

/** Collects what a writer must correct, with the line where to do it. */
export type Complain = (line: number, message: string) => void;
type Values = ReadonlyMap<string, Line>;
export interface Front {
    readonly id: string | undefined;
    readonly title: string | undefined;
    readonly status: Spec['status'] | undefined;
    /** Undefined for an unusable address, null for a feature without a screen. */
    readonly route: string | null | undefined;
    readonly roles: readonly string[] | undefined;
    readonly code: readonly string[] | undefined;
    readonly lineOf: (key: string) => number;
    /** Number of lines before the body. */
    readonly end: number;
}

const required = ['id', 'title', 'status', 'roles', 'code'];
const known = [...required, 'route'];
const statuses: readonly Spec['status'][] = ['draft', 'ready', 'retired'];

function unquoted(text: string): string {
    const [, double, single] = /^(?:"(.*)"|'(.*)')$/su.exec(text) ?? [];
    if (double !== undefined) return double.replaceAll(/\\(["\\/])/gu, '$1');
    return single === undefined ? text : single.replaceAll("''", "'");
}
/** `[a, b]` or one `- a` per line. A formatter may break the first form over several lines. */
function listOf(text: string): readonly string[] | undefined {
    const [, inner] = /^\[(.*)\]$/su.exec(text) ?? [];
    if (inner !== undefined) {
        const parts = inner.match(/(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^,"'])+/gsu) ?? [];
        return parts.map((part) => unquoted(part.trim())).filter((part) => part !== '');
    }
    const rows = text.split('\n');
    if (!rows.every((row) => /^-\s/u.test(row))) return undefined;
    return rows.map((row) => unquoted(row.slice(1).trim())).filter((row) => row !== '');
}

/** Lines that are indented or start with `- ` or `]` continue the value above them. */
function readValues(source: readonly string[], end: number, complain: Complain): Values {
    const values = new Map<string, { number: number; text: string }>();
    let open: { number: number; text: string } | undefined;
    for (const [index, row] of source.slice(0, end).entries()) {
        const text = row.trim();
        if (index === 0 || text === '' || text.startsWith('#')) continue;
        const [, key, value = ''] = /^([\w-]+)\s*:(?:\s+(.*))?$/u.exec(row.trimEnd()) ?? [];
        if (key !== undefined) {
            open = { number: index + 1, text: value.trim() };
            if (values.has(key)) complain(open.number, `머리말에 ‘${key}’를 한 번만 적으세요.`);
            else values.set(key, open);
        } else if (open && /^(?:\s|- |\])/u.test(row)) open.text += '\n' + text;
        else complain(index + 1, '머리말은 ‘이름: 값’ 형식으로 적으세요.');
    }
    for (const value of values.values()) value.text = value.text.trim();
    return values;
}

class FrontReader {
    constructor(
        private readonly values: Values,
        private readonly complain: Complain
    ) {}
    readonly lineOf = (key: string): number => this.values.get(key)?.number ?? 1;
    checkKeys(): void {
        for (const [key, { number }] of this.values)
            if (!known.includes(key))
                this.complain(
                    number,
                    `머리말에 쓸 수 없는 항목입니다: ‘${short(key)}’. ${known.join(', ')}만 쓰세요.`
                );
        for (const key of required)
            if (!this.values.has(key)) this.complain(1, `머리말에 ‘${key}’를 적으세요.`);
    }
    id(): string | undefined {
        const id = this.#text('id');
        if (id === undefined || featureIdSchema.safeParse(id).success) return id;
        const hint = 'TODO-ADD처럼 대문자 단어를 -로 이으세요.';
        this.#refuse('id', `기능 ID ‘${short(id)}’의 형식이 틀렸습니다. ${hint}`);
        return undefined;
    }
    title(): string | undefined {
        const title = this.#text('title');
        if (title !== '') return title;
        this.#refuse('title', '기능 이름을 적으세요.');
        return undefined;
    }
    status(): Spec['status'] | undefined {
        const text = this.#text('status');
        const status = statuses.find((item) => item === text);
        if (text !== undefined && status === undefined)
            this.#refuse('status', 'status에는 draft, ready, retired 중 하나를 적으세요.');
        return status;
    }
    route(): string | null | undefined {
        const route = this.#text('route');
        if (route === undefined) return null;
        if (screenPathSchema.safeParse(route).success) return route;
        this.#refuse(
            'route',
            'route는 /todos처럼 /로 시작하는 주소로 적으세요. 화면이 없으면 이 줄을 지우세요.'
        );
        return undefined;
    }
    roles(): readonly string[] | undefined {
        const roles = this.#list('roles', 'guest');
        if (roles === undefined) return undefined;
        if (roles.length > 0 && roles.every((role) => roleSchema.safeParse(role).success))
            return roles;
        this.#refuse(
            'roles',
            'roles에 역할을 하나 이상 적으세요. 이름에는 영문자, 숫자, _와 -만 쓰세요.'
        );
        return undefined;
    }
    code(): readonly string[] | undefined {
        return this.#list('code', 'src/todos/add.ts');
    }
    #text(key: string): string | undefined {
        const value = this.values.get(key);
        return value && unquoted(value.text.replaceAll('\n', ' '));
    }
    #list(key: string, example: string): readonly string[] | undefined {
        const value = this.values.get(key);
        const list = value && listOf(value.text);
        if (value && !list) this.#refuse(key, `${key}는 [${example}]처럼 목록으로 적으세요.`);
        return list;
    }
    #refuse(key: string, message: string): void {
        this.complain(this.lineOf(key), message);
    }
}

export function readFront(source: readonly string[], complain: Complain): Front | undefined {
    const end = source.findIndex((line, index) => index > 0 && line.trimEnd() === '---');
    if (source[0]?.trimEnd() !== '---' || end === -1) {
        complain(1, '문서 맨 앞에 ---로 둘러싼 머리말을 적으세요.');
        return undefined;
    }
    const reader = new FrontReader(readValues(source, end, complain), complain);
    reader.checkKeys();
    return {
        id: reader.id(),
        title: reader.title(),
        status: reader.status(),
        route: reader.route(),
        roles: reader.roles(),
        code: reader.code(),
        lineOf: reader.lineOf,
        end: end + 1,
    };
}
