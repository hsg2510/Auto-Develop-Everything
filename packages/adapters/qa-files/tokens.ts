export interface Token {
    /** `mark` is a single sign or an arrow. `text` is the value of a string or template. */
    readonly kind: 'name' | 'text' | 'mark' | 'pattern';
    readonly value: string;
    /** Position in the source. */
    readonly at: number;
}
/** Stands in a text where a program would insert a value. */
export const HOLE = '${…}';

// Sticky, so that each expression matches only at the current position. None can take more than
// linear time on a string or pattern that never ends. An address in JSX is not a comment.
const gap = /(?:\s|(?<!:)\/\/[^\n\r\u2028\u2029]*|\/\*[\s\S]*?(?:\*\/|$))+/uy;
const word = /[\p{ID_Start}$_\d][\p{ID_Continue}$\u200C\u200D]*/uy;
const quoted = /'(?:[^'\\\n\r]|\\(?:\r\n|[\s\S]))*'|"(?:[^"\\\n\r]|\\(?:\r\n|[\s\S]))*"/uy;
const pattern =
    /\/(?![*/])(?:[^\\/[\n\r]|\\[^\n\r]|\[(?:[^\]\\\n\r]|\\[^\n\r])*\])+\/\p{ID_Continue}*/uy;
const chunk = /(?:[^`\\$]|\\[\s\S]|\$(?!\{))*/uy;
const mark = /=>|[\s\S]/uy;
// After any other word a slash divides.
const operators: ReadonlySet<string> = new Set(
    'await case delete do else in instanceof new of return throw typeof void yield'.split(' ')
);

const controls: ReadonlyMap<string, string> = new Map([
    ['n', '\n'],
    ['r', '\r'],
    ['t', '\t'],
]);
/** The value of a string literal between its quotes. */
function cooked(raw: string): string {
    return raw.replaceAll(
        /\\(?:u\{([\da-f]{1,6})\}|u([\da-f]{4})|x([\da-f]{2})|(\r\n|[\s\S]))/giu,
        (_whole: string, long?: string, four?: string, two?: string, sign?: string) => {
            // A backslash before a line break only continues the line.
            if (sign !== undefined) return controls.get(sign) ?? sign.replaceAll(/[\r\n]/gu, '');
            const point = Number.parseInt(long ?? four ?? two ?? '', 16);
            return point <= 0x10_ff_ff ? String.fromCodePoint(point) : '';
        }
    );
}

/** Splits JavaScript, TypeScript and JSX roughly, as far as finding calls requires. */
class Scanner {
    readonly #tokens: Token[] = [];
    // Backticks without an end. Trying them again inside of others would take exponential time.
    readonly #single = new Set<number>();
    #at: number;
    constructor(private readonly source: string) {
        this.#at = source.startsWith('#!') ? source.search(/[\n\r]|$/u) : 0;
    }
    all(): readonly Token[] {
        let more = true;
        while (more) more = this.#step();
        return this.#tokens;
    }
    /** Reads one token. False at the end. */
    #step(): boolean {
        this.#take(gap);
        if (this.#at >= this.source.length) return false;
        const at = this.#at;
        const token = this.#name(at) ?? this.#text(at) ?? this.#pattern(at);
        this.#tokens.push(token ?? { kind: 'mark', value: this.#take(mark) ?? '', at });
        return true;
    }
    #name(at: number): Token | undefined {
        const value = this.#take(word);
        return value === undefined ? undefined : { kind: 'name', value, at };
    }
    #text(at: number): Token | undefined {
        const raw = this.#take(quoted);
        const value = raw === undefined ? this.#template() : cooked(raw.slice(1, -1));
        return value === undefined ? undefined : { kind: 'text', value, at };
    }
    /** Undefined when the sign is not the start of a template, such as one in the text of JSX. */
    #template(): string | undefined {
        const start = this.#at;
        if (this.source[start] !== '`' || this.#single.has(start)) return undefined;
        this.#at += 1;
        let value = cooked(this.#take(chunk) ?? '');
        while (this.source[this.#at] === '$' && this.#skipExpression())
            value += HOLE + cooked(this.#take(chunk) ?? '');
        if (this.source[this.#at] === '`') {
            this.#at += 1;
            return value;
        }
        this.#single.add(start);
        this.#at = start;
        return undefined;
    }
    /** Nothing inside `${…}` is a call that declares a test. */
    #skipExpression(): boolean {
        const kept = this.#tokens.length;
        this.#at += 1;
        let depth = 0;
        do {
            if (!this.#step()) break;
            const { kind, value } = this.#tokens.at(-1) ?? {};
            if (kind === 'mark' && value === '{') depth += 1;
            if (kind === 'mark' && value === '}') depth -= 1;
        } while (depth > 0);
        this.#tokens.length = kept;
        return depth === 0;
    }
    #pattern(at: number): Token | undefined {
        const last = this.#tokens.at(-1);
        const operand =
            last?.kind === 'mark' ? ')]}<'.includes(last.value) : !operators.has(last?.value ?? '');
        if (last !== undefined && operand) return undefined;
        const value = this.#take(pattern);
        return value === undefined ? undefined : { kind: 'pattern', value, at };
    }
    #take(expression: RegExp): string | undefined {
        expression.lastIndex = this.#at;
        const [found] = expression.exec(this.source) ?? [];
        if (found === undefined || found === '') return undefined;
        this.#at += found.length;
        return found;
    }
}
export function tokenize(source: string): readonly Token[] {
    return new Scanner(source).all();
}

const partners: Readonly<Record<string, string>> = { ')': '(', ']': '[', '}': '{' };
/**
 * Index of the closing bracket for each opening one. The text of JSX may contain single brackets
 * but no single braces, so a brace closes every bracket inside of it and nothing else crosses one.
 */
export function pairsOf(tokens: readonly Token[]): ReadonlyMap<number, number> {
    const pairs = new Map<number, number>();
    const open: { index: number; value: string }[] = [];
    for (const [index, { kind, value }] of tokens.entries()) {
        if (kind !== 'mark') continue;
        if ('([{'.includes(value)) open.push({ index, value });
        const partner = partners[value];
        if (partner === undefined) continue;
        const barrier = value === '}' ? -1 : open.findLastIndex((item) => item.value === '{');
        const start = open.findLastIndex((item) => item.value === partner);
        if (start === -1 || start < barrier) continue;
        const [first] = open.splice(start);
        if (first) pairs.set(first.index, index);
    }
    return pairs;
}
