import type { QaTarget } from '@ade/contracts';

export interface VisitValues {
    readonly unique: string;
    readonly account: { readonly id: string; readonly secret: string } | undefined;
    /** Access tokens of the entry. They have no placeholder, because no step may use them. */
    readonly tokens: readonly string[];
}
const SECRET = '[secret]';
const ACCOUNT_SECRET = '{{account.secret}}';

/** An outline quotes texts, and an address encodes them. */
function spellings(value: string): readonly string[] {
    const quoted = JSON.stringify(value).slice(1, -1);
    const all = [value, quoted, quoted.replaceAll("'", "''"), encodeURIComponent(value)];
    return [...new Set(all)].filter((spelling) => spelling !== '');
}
function escaped(text: string): string {
    return text.replaceAll(/[\\^$.*+?()[\]{}|/]/gu, String.raw`\$&`);
}
type Marks = ReadonlyMap<string, string>;
function marksOf(entries: readonly (readonly [string, string])[]): Marks {
    return new Map(
        entries
            .flatMap(([value, mark]) => spellings(value).map((text) => [text, mark] as const))
            .toSorted(([left], [right]) => right.length - left.length)
    );
}
/** Replaces in one pass, so that a value such as `account` cannot damage a placeholder. */
function replace(text: string, marks: Marks): readonly { text: string; mark: boolean }[] {
    if (marks.size === 0) return [{ text, mark: false }];
    const pattern = new RegExp(`(${[...marks.keys()].map((key) => escaped(key)).join('|')})`, 'gu');
    return text.split(pattern).map((part, index) => {
        const mark = index % 2 === 1 ? marks.get(part) : undefined;
        return { text: mark ?? part, mark: mark !== undefined };
    });
}

/** Knows the real values of one visit. Nothing outside of the browser ever sees them. */
export class Placeholders {
    readonly #secrets: Marks;
    readonly #values: Marks;
    constructor(private readonly values: VisitValues) {
        const { unique, account, tokens } = values;
        this.#secrets = marksOf([
            ...tokens.map((token) => [token, SECRET] as const),
            ...(account ? [[account.secret, ACCOUNT_SECRET] as const] : []),
        ]);
        this.#values = marksOf([
            ...(account ? [[account.id, '{{account.id}}'] as const] : []),
            [unique, '{{unique}}'],
        ]);
    }
    get secret(): string | undefined {
        return this.values.account?.secret;
    }
    get tokens(): readonly string[] {
        return this.values.tokens;
    }
    /** Undefined when the text needs an account that the role does not have. */
    fill(text: string, encode: (value: string) => string = String): string | undefined {
        const { unique, account } = this.values;
        if (!account && /\{\{account\.(?:id|secret)\}\}/u.test(text)) return undefined;
        return text
            .split(/(\{\{(?:unique|account\.id|account\.secret)\}\})/u)
            .map((part) => {
                if (part === '{{unique}}') return encode(unique);
                if (part === '{{account.id}}') return encode(account?.id ?? '');
                return part === ACCOUNT_SECRET ? encode(account?.secret ?? '') : part;
            })
            .join('');
    }
    target({ role, name, inside }: QaTarget): QaTarget | undefined {
        const filled = this.fill(name);
        const around = inside === undefined ? undefined : this.fill(inside);
        if (filled === undefined || (inside !== undefined && around === undefined))
            return undefined;
        return { role, name: filled, ...(around === undefined ? {} : { inside: around }) };
    }
    /** Secrets go first, because an account name may contain its own password. */
    hide(text: string): string {
        return replace(text, this.#secrets)
            .flatMap((part) => (part.mark ? [part] : replace(part.text, this.#values)))
            .map((part) => part.text)
            .join('');
    }
    /** For the content of a password field, which is secret whatever it is. */
    mask(value: string): string {
        return value === this.secret ? ACCOUNT_SECRET : SECRET;
    }
}
