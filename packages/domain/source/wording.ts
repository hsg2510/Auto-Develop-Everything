import type { Need } from '@ade/contracts';

const HOLE = '{}';

export function plain(text: string): string {
    return text.normalize('NFKC').replaceAll(/\s+/gu, ' ').trim();
}
function escaped(text: string): string {
    return text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);
}
export type Match = 'exact' | 'partly' | 'none';
/** Compares a name in the code, which can have computed parts, with the one on the page. */
export function matchName(pattern: string | null, name: string): Match {
    if (pattern === null) return 'none';
    const [wanted, seen] = [plain(pattern), plain(name)];
    if (wanted === '' || seen === '') return 'none';
    if (!wanted.includes(HOLE)) return wanted === seen ? 'exact' : 'none';
    // Nothing but computed parts would fit every name.
    if (!/[\p{L}\p{N}]/u.test(wanted.replaceAll(HOLE, ''))) return 'none';
    const parts = wanted.split(HOLE).map((part) => escaped(part));
    return new RegExp('^' + parts.join('.*') + '$', 'su').test(seen) ? 'partly' : 'none';
}
/** The code can name several controls or options of which any will do: `Editor | Admin`. */
export function matches(pattern: string | null, name: string): boolean {
    return (pattern ?? '').split(' | ').some((part) => matchName(part, name) !== 'none');
}

export function describeNeed({ name, value, negated }: Need): string {
    const wanted = value === null ? name : name + ': ' + value;
    return negated ? wanted + ' 아님' : wanted;
}
export function describeNeeds(needs: readonly Need[]): string {
    return needs.map((need) => describeNeed(need)).join(' + ');
}
