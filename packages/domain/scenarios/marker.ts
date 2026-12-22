import { createHash } from 'node:crypto';
import { markerSchema, type ActionSpec, type Observation } from '@ade/contracts';

// Vowels and `c` are left out so that a marker never spells a word or prefix that
// the privacy filters mask, such as "otp", "tel" or "cc-". Digits are left out of the
// ordinal because "…-1 2026-12-22" would be masked as a long number.
const alphabet = 'bdfghjkmnpqrstvwxz';

function letters(value: number): string {
    let rest = value;
    let text = '';
    do {
        text = alphabet.charAt(rest % alphabet.length) + text;
        rest = Math.floor(rest / alphabet.length);
    } while (rest > 0);
    return text;
}

/** Text that proves which run created a record. The same run and ordinal always agree. */
export function markerFor(runId: string, ordinal: number): string {
    if (!Number.isSafeInteger(ordinal) || ordinal < 0) throw new Error('Invalid marker ordinal');
    const bytes = createHash('sha256').update(runId).digest().subarray(0, 6);
    const run = [...bytes].map((byte) => alphabet.charAt(byte % alphabet.length)).join('');
    const marker = markerSchema.safeParse('ade-' + run + '-' + letters(ordinal));
    if (!marker.success) throw new Error('Invalid marker ordinal');
    return marker.data;
}

/** A longer marker that merely starts with this one is a different record. */
export function mentions(text: string, marker: string): boolean {
    let from = text.indexOf(marker);
    while (from !== -1) {
        const before = text.charAt(from - 1);
        const after = text.charAt(from + marker.length);
        if (!/[a-z0-9-]/iu.test(before) && !/[a-z0-9]/iu.test(after)) return true;
        from = text.indexOf(marker, from + 1);
    }
    return false;
}

/** Which record a control is about. The innermost region counts before the page around it. */
export function closestMarker(
    action: ActionSpec,
    { dialogs, headings }: Pick<Observation, 'dialogs' | 'headings'>,
    markers: readonly string[]
): string | undefined {
    const texts = [...action.context.split(' / ').toReversed(), ...dialogs, ...headings];
    for (const text of texts) {
        const marker = markers.find((item) => mentions(text, item));
        if (marker !== undefined) return marker;
    }
    return undefined;
}
