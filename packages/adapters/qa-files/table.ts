import { readable, type Line } from './markdown.js';

export interface Row {
    readonly number: number;
    readonly cells: readonly string[];
    /** The same cells with their markup. */
    readonly written: readonly string[];
}
export interface Table {
    readonly head: readonly string[];
    readonly rows: readonly Row[];
}

/** Takes tables out of a section. Blank lines remain in their place and keep entries apart. */
export function splitTables(lines: readonly Line[]): {
    readonly rows: readonly Line[];
    readonly rest: readonly Line[];
} {
    const rows: Line[] = [];
    const rest: Line[] = [];
    let inside = false;
    for (const line of lines) {
        const text = line.text.trim();
        // As in Markdown, a table goes on without a leading `|` until a blank line or a list.
        inside = text.startsWith('|') || (inside && text !== '' && !/^[-*+]\s/u.test(text));
        if (inside) rows.push(line);
        rest.push(inside ? { ...line, text: '' } : line);
    }
    return { rows, rest };
}
function writtenIn(row: string): readonly string[] {
    const inner = row
        .trim()
        .replace(/^\|/u, '')
        .replace(/(?<!\\)\|$/u, '');
    return inner.split(/(?<!\\)\|/u).map((cell) => cell.replaceAll(String.raw`\|`, '|').trim());
}
function cellsOf(row: string): readonly string[] {
    return writtenIn(row).map((cell) => readable(cell));
}
/** Undefined when the lines do not start with a head and the rule below it. */
export function readTable(lines: readonly Line[]): Table | undefined {
    const [head, rule, ...rows] = lines.filter(({ text }) => text.trim() !== '');
    if (head === undefined || rule === undefined) return undefined;
    if (!cellsOf(rule.text).every((cell) => /^:?-+:?$/u.test(cell))) return undefined;
    return {
        head: cellsOf(head.text),
        rows: rows.map(({ number, text }) => ({
            number,
            cells: cellsOf(text),
            written: writtenIn(text),
        })),
    };
}
