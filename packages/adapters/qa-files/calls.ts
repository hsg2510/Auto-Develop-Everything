import { HOLE, pairsOf, tokenize, type Token } from './tokens.js';

export interface TestCall {
    readonly title: string;
    readonly line: number;
    readonly active: boolean;
}
export interface TestSource {
    /** Whether the file drives a browser. */
    readonly browser: boolean;
    readonly calls: readonly TestCall[];
}
interface Call {
    readonly at: number;
    readonly suite: boolean;
    readonly active: boolean;
    /** Tokens of the opening and closing bracket around the arguments. */
    readonly open: number;
    readonly close: number;
}

const heads = new Set(['test', 'it', 'fit', 'xit', 'xtest', 'describe', 'fdescribe', 'xdescribe']);
// A group of arguments or a table stands between these and the title.
const prepared = new Set(['each', 'for', 'skipIf', 'runIf']);
const idle = new Set(['skip', 'todo', 'fixme', 'fails', 'failing', 'fail']);
const modifiers = new Set([
    ...prepared,
    ...idle,
    'only',
    'concurrent',
    'sequential',
    'shuffle',
    'describe',
    'parallel',
    'serial',
]);
const suites = /^[fx]?describe$/u;

class Finder {
    readonly #tokens: readonly Token[];
    readonly #pairs: ReadonlyMap<number, number>;
    constructor(private readonly source: string) {
        this.#tokens = tokenize(source);
        this.#pairs = pairsOf(this.#tokens);
    }
    read(): TestSource {
        const calls = this.#tokens.flatMap((_token, index) => this.#call(index) ?? []);
        const asleep = calls.filter(({ suite, active }) => suite && !active);
        const tests = calls.flatMap((call): readonly TestCall[] => {
            const title = call.suite ? undefined : this.#title(call.open + 1);
            if (title === undefined) return [];
            const covered = asleep.some(({ open, close }) => open < call.at && call.at < close);
            const line = this.source.slice(0, this.#tokens[call.at]?.at).split('\n').length;
            return [{ title, line, active: call.active && !covered }];
        });
        return {
            browser: this.#tokens.some((_token, index) => this.#browser(index)),
            calls: tests,
        };
    }
    #is(index: number, value: string): boolean {
        const token = this.#tokens[index];
        return token?.kind === 'mark' && token.value === value;
    }
    #name(index: number): string {
        const token = this.#tokens[index];
        return token?.kind === 'name' ? token.value : '';
    }
    #call(at: number): Call | undefined {
        const head = this.#name(at);
        // `pattern.test('…')` declares nothing.
        if (!heads.has(head) || this.#is(at - 1, '.')) return undefined;
        const chain = this.#chain(at + 1);
        if (chain === undefined) return undefined;
        const { words, open } = chain;
        const close = this.#pairs.get(open) ?? this.#tokens.length;
        const suite = suites.test(head) || words.includes('describe');
        const off = head.startsWith('x') || words.some((word) => idle.has(word));
        return { at, suite, open, close, active: !off && !this.#optedOut(open, close) };
    }
    /** Follows `.each(table)`, `.skip` and type arguments up to the bracket before the title. */
    #chain(start: number): { words: readonly string[]; open: number } | undefined {
        const words: string[] = [];
        let waiting = false;
        let index = start;
        while (index < this.#tokens.length) {
            const word = this.#is(index, '.') ? this.#name(index + 1) : undefined;
            if (word !== undefined) {
                if (!modifiers.has(word)) return undefined;
                words.push(word);
                waiting = prepared.has(word);
                index += 2;
            } else if (this.#is(index, '<')) index = this.#afterTypes(index);
            else if (waiting) {
                waiting = false;
                index = (this.#pairs.get(index) ?? index) + 1;
            } else return this.#is(index, '(') ? { words, open: index } : undefined;
        }
        return undefined;
    }
    #afterTypes(start: number): number {
        let depth = 0;
        for (let index = start; index < this.#tokens.length; index += 1) {
            if (this.#is(index, '<')) depth += 1;
            if (this.#is(index, '>')) depth -= 1;
            if (depth === 0) return index + 1;
            index = this.#pairs.get(index) ?? index;
        }
        return this.#tokens.length;
    }
    /** Vitest takes a test without a body as a plan, and options such as `{ skip: true }`. */
    #optedOut(open: number, close: number): boolean {
        if (this.#tokens[open + 1]?.kind !== 'text') return false;
        if (this.#is(open + 2, ')')) return true;
        if (!this.#is(open + 2, ',') || !this.#is(open + 3, '{')) return false;
        const end = Math.min(this.#pairs.get(open + 3) ?? close, close);
        return this.#tokens
            .slice(open + 4, end)
            .some(
                ({ value }, index) =>
                    idle.has(value) &&
                    this.#is(open + 5 + index, ':') &&
                    this.#name(open + 6 + index) === 'true'
            );
    }
    #title(index: number): string | undefined {
        const token = this.#tokens[index];
        if (token?.kind !== 'text') return undefined;
        // What follows the first text, such as `+ name`, is unknown.
        const whole = this.#is(index + 1, ',') || this.#is(index + 1, ')');
        return whole ? token.value : token.value + HOLE;
    }
    #browser(index: number): boolean {
        const token = this.#tokens[index];
        if (token?.kind !== 'text') return false;
        if (!/^(?:@playwright\/test|cypress)(?:\/|$)/u.test(token.value)) return false;
        const before = this.#name(index - 1);
        if (before === 'import') return true;
        if (before === 'from') return !this.#typesOnly(index);
        return this.#is(index - 1, '(') && ['import', 'require'].includes(this.#name(index - 2));
    }
    /** `import type { Page }` leaves nothing at run time. */
    #typesOnly(index: number): boolean {
        const start = this.#tokens
            .slice(0, index)
            .findLastIndex(({ kind, value }) => kind === 'name' && value === 'import');
        const next = this.#tokens[start + 2]?.value;
        return this.#name(start + 1) === 'type' && next !== 'from' && next !== ',';
    }
}
/** Finds the tests that a file declares, without running it. */
export function findTests(source: string): TestSource {
    return new Finder(source).read();
}
