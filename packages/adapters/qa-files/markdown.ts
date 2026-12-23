export interface Line {
    readonly number: number;
    readonly text: string;
}
/** A fenced block with the word after its opening fence. */
export interface Block extends Line {
    readonly info: string;
}
export interface Section extends Line {
    readonly level: number;
    readonly lines: readonly Line[];
}
export interface Reading {
    /** Lines outside of fenced blocks and comments. Only these have a structure. */
    readonly lines: readonly Line[];
    readonly blocks: readonly Block[];
}

export function splitLines(source: string): readonly string[] {
    return source.replace(/^\uFEFF/u, '').split(/\r?\n/u);
}

/** Length of the text before a comment. In code or after a backslash the sign is only text. */
function commentStart(text: string): number {
    const signs = text.matchAll(/\\.|(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|<!--/gu);
    for (const { 0: sign, index } of signs) if (sign === '<!--') return index;
    return text.length;
}
const opening = /^\s*(?:[-*+]\s+)?(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/u;
class Reader implements Reading {
    readonly lines: Line[] = [];
    readonly blocks: Block[] = [];
    #fence = '';
    #info = '';
    #start = 0;
    #content: string[] = [];
    #comment = false;
    read(text: string, number: number): void {
        if (this.#fence !== '') this.#inside(text);
        else if (!this.#opens(text, number)) this.lines.push({ number, text: this.#visible(text) });
    }
    #opens(text: string, number: number): boolean {
        const [, fence, info = ''] = this.#comment ? [] : (opening.exec(text) ?? []);
        if (fence === undefined) return false;
        this.#fence = fence;
        this.#info = info;
        this.#start = number;
        this.#content = [];
        return true;
    }
    #inside(text: string): void {
        const end = text.trim();
        if (!end.startsWith(this.#fence) || end !== end.charAt(0).repeat(end.length)) {
            this.#content.push(text);
            return;
        }
        this.blocks.push({
            info: this.#info,
            number: this.#start,
            text: this.#content.join('\n'),
        });
        this.#fence = '';
    }
    #visible(text: string): string {
        let rest = text;
        let shown = '';
        while (rest !== '') {
            const start = this.#comment ? 0 : commentStart(rest);
            shown += rest.slice(0, start);
            const end = rest.indexOf('-->', start);
            this.#comment = start < rest.length && end === -1;
            rest = end === -1 || start === rest.length ? '' : rest.slice(end + 3);
        }
        return shown;
    }
}
export function readMarkdown(source: readonly string[], skip = 0): Reading {
    const reader = new Reader();
    for (const [index, text] of source.entries()) if (index >= skip) reader.read(text, index + 1);
    return reader;
}

/** Headings with the lines below each. Lines before the first heading are left out. */
export function sectionsOf(lines: readonly Line[]): readonly Section[] {
    const sections: (Section & { readonly lines: Line[] })[] = [];
    for (const line of lines) {
        const [, marks, text = ''] = /^ {0,3}(#{1,6})(?:\s+(.*))?$/u.exec(line.text) ?? [];
        if (marks === undefined) sections.at(-1)?.lines.push(line);
        else {
            const title = text.replace(/(?:^|\s)#+\s*$/u, '').trim();
            sections.push({ level: marks.length, number: line.number, text: title, lines: [] });
        }
    }
    return sections;
}

const bullet = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(.*)$/u;
const divider = /^\s*([-*_])(?:\s*\1){2,}\s*$/u;
export interface Entry extends Line {
    /** False for text outside of a list. */
    readonly listed: boolean;
}
/** List entries and paragraphs. A wrapped line belongs to the entry before it. */
export function entriesOf(lines: readonly Line[]): readonly Entry[] {
    const entries: { number: number; text: string; listed: boolean }[] = [];
    let wrapped = false;
    for (const { number, text } of lines) {
        const own = divider.test(text) ? '' : text.trim();
        const first = own === '' ? undefined : bullet.exec(text)?.[1];
        const last = entries.at(-1);
        if (first !== undefined) entries.push({ number, text: first, listed: true });
        else if (own !== '' && last && (wrapped || (last.listed && /^\s/u.test(text))))
            last.text += ' ' + own;
        else if (own !== '') entries.push({ number, text: own, listed: false });
        wrapped = own !== '';
    }
    return entries;
}

/** The text as a reader sees it. Formatters add escapes that no screen shows. */
export function readable(text: string): string {
    return text
        .replaceAll(
            /(`+)(.*?)\1|\\([!-/:-@[-`{-~])/gu,
            (_whole: string, _ticks?: string, inner?: string, escaped?: string) =>
                inner ?? escaped ?? ''
        )
        .replaceAll('`', '')
        .trim();
}
