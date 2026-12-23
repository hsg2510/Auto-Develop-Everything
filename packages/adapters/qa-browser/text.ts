import type { Passage } from './page-kit.js';

function normal(text: string): string {
    return text
        .normalize('NFC')
        .replaceAll(/[\u00AD\u200B\uFEFF]/gu, '')
        .replaceAll(/[\s\u0001]+/gu, (run) => (/\s/u.test(run) ? ' ' : '\u0001'));
}
/** Where two elements meet, the reader may or may not see a space. Both ways are accepted. */
function patternOf(wanted: string): RegExp | undefined {
    const words = normal(wanted).trim().split(' ');
    const escaped = words.map((word) =>
        word.replaceAll(/[^]/gu, (letter) =>
            /[\\^$.*+?()[\]{}|/]/u.test(letter) ? `\\${letter}\u0001?` : `${letter}\u0001?`
        )
    );
    const source = escaped.join('[ \u0001]');
    return source === '' ? undefined : new RegExp(source, 'gu');
}
/** Number of places without overlap where the text can be read. */
export function occurrences({ raw, shown }: Passage, wanted: string): number {
    const pattern = patternOf(wanted);
    if (!pattern) return 0;
    const counts = [raw, shown].map((text) => [...normal(text).matchAll(pattern)].length);
    return Math.max(...counts);
}
export function passageOf(text: string): Passage {
    return { raw: text, shown: text };
}
function withoutFaded(text: string): string {
    return text.replaceAll(/\u0002[^\u0003]*\u0003/gu, ' ');
}
function withFaded(text: string): string {
    return text.replaceAll(/[\u0002\u0003]/gu, '');
}
/** Without the parts that fade in or out and cannot be seen at the moment. */
export function solid({ raw, shown }: Passage): Passage {
    return { raw: withoutFaded(raw), shown: withoutFaded(shown) };
}
export function whole({ raw, shown }: Passage): Passage {
    return { raw: withFaded(raw), shown: withFaded(shown) };
}
export function sameText(left: string, right: string): boolean {
    return normal(left).trim() === normal(right).trim();
}
