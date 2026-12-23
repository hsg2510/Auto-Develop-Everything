// Controls, lone surrogates, line separators and marks that reorder the text around them.
const hidden = String.raw`\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069`;
const gaps = new RegExp(String.raw`[\s${hidden}]+`, 'gu');
const escapable = new RegExp(`[${hidden}]`, 'gu');

/** Texts come from pages and models. On one line they cannot start a new block or statement. */
export function oneLine(text: string): string {
    return text.replaceAll(gaps, ' ').trim();
}
export function short(text: string, limit = 60): string {
    const line = oneLine(text);
    if (line.length <= limit) return line;
    // The expression counts whole characters, so that none is cut in half.
    const [start = ''] = new RegExp(`^.{0,${String(limit - 1)}}`, 'u').exec(line) ?? [];
    return start === line ? line : start + '…';
}
/** Shows the text itself in Markdown, whatever markup, HTML or address it contains. */
export function plain(text: string): string {
    return oneLine(text)
        .replaceAll(/[\\`*_[\]<>|~&]/gu, String.raw`\$&`)
        .replaceAll(/:(?=\/\/)|(?<=www)\./giu, String.raw`\$&`);
}
/** Inline code. The delimiter is longer than every run of backticks inside. */
export function code(text: string): string {
    const line = oneLine(text);
    const runs = [...line.matchAll(/`+/gu)].map(([run]) => run.length);
    const tick = '`'.repeat(Math.max(0, ...runs) + 1);
    const pad = runs.length > 0 ? ' ' : '';
    return tick + pad + line + pad + tick;
}

/** Nothing at all when there is nothing to say. */
export function chapter(title: string, lines: readonly string[]): readonly string[] {
    return lines.length === 0 ? [] : ['', `## ${title}`, '', ...lines];
}

function unit(char: string): string {
    return String.raw`\u` + (char.codePointAt(0) ?? 0).toString(16).padStart(4, '0');
}
/** Escapes for a string in JSON, JavaScript and TypeScript. */
export function escapeHidden(text: string): string {
    return text.replaceAll(escapable, (char) => (char === '\n' ? String.raw`\n` : unit(char)));
}
/** JSON that contains no character with a meaning in Markdown or HTML. */
export function inertJson(value: unknown): string {
    // Line breaks between the values are the only controls that JSON itself contains.
    return JSON.stringify(value, null, 4)
        .split('\n')
        .map((line) => escapeHidden(line).replaceAll(/[`<>&]/gu, (char) => unit(char)))
        .join('\n');
}

/** Independent of the language of the computer. */
export function compare(one: string, other: string): number {
    if (one === other) return 0;
    return one < other ? -1 : 1;
}
