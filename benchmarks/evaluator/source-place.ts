import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Place } from '@ade/contracts';
import type { Spot } from './source-oracle.js';

/** First and last line, counted from 1. */
interface Range {
    readonly from: number;
    readonly to: number;
}

function once(text: string, part: string, from = 0): number {
    const at = text.indexOf(part, from);
    if (at === -1) throw new Error('The project does not contain: ' + part);
    if (from === 0 && text.includes(part, at + 1)) throw new Error('Not unique: ' + part);
    return at;
}
/** End of an opening tag. Braces hold code, in which `>` is no end. */
function endOfTag(text: string, start: number): number {
    let depth = 0;
    let quote = '';
    for (let at = start; at < text.length; at++) {
        const char = text.charAt(at);
        if (quote !== '') {
            if (char === quote) quote = '';
        } else if (`"'\``.includes(char)) quote = char;
        else if (char === '{') depth += 1;
        else if (char === '}') depth -= 1;
        else if (char === '>' && depth === 0) return at;
    }
    throw new Error('Open tag');
}
function element(text: string, tag: string, at: number): readonly [number, number] {
    const start = Math.max(...[' ', '\n', '>'].map((end) => text.lastIndexOf('<' + tag + end, at)));
    if (start === -1) throw new Error('No element ' + tag);
    const open = endOfTag(text, start);
    if (text.charAt(open - 1) === '/') return [start, open];
    return [start, text.indexOf('</' + tag + '>', open)];
}
function lineOf(text: string, at: number): number {
    return text.slice(0, at).split('\n').length;
}
export function rangeOf(text: string, { near, tag, after }: Spot): Range {
    const at = once(text, near, after === undefined ? 0 : once(text, after));
    const [start, end] = tag === undefined ? [at, at + near.length] : element(text, tag, at);
    if (end < at) throw new Error('Outside of ' + (tag ?? 'the file') + ': ' + near);
    return { from: lineOf(text, start), to: lineOf(text, end) };
}

/** Finds the places of the answer key in the files of a project. */
export class ProjectMap {
    readonly #texts: ReadonlyMap<string, string>;
    private constructor(texts: ReadonlyMap<string, string>) {
        this.#texts = texts;
    }
    static async read(folder: string, files: Iterable<string>): Promise<ProjectMap> {
        const read = [...new Set(files)].map(
            async (file) => [file, await readFile(path.join(folder, file), 'utf8')] as const
        );
        return new ProjectMap(new Map(await Promise.all(read)));
    }
    text(file: string): string {
        const text = this.#texts.get(file);
        if (text === undefined) throw new Error('File was not read: ' + file);
        return text;
    }
    range(spot: Spot): Range {
        return rangeOf(this.text(spot.file), spot);
    }
    covers(spot: Spot, { file, line }: Place): boolean {
        if (file !== spot.file) return false;
        const { from, to } = this.range(spot);
        return line >= from && line <= to;
    }
}
