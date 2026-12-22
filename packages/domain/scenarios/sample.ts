import type { ActionSpec, InputChoice } from '@ade/contracts';
import { rangeOf, type Range } from './range.js';

type Partition = InputChoice['partition'];
export interface BoundarySample {
    readonly input: InputChoice;
    readonly constraint: string;
    readonly expected: 'accept' | 'reject';
}

// Largest value that the input contract can carry.
const longest = 4096;
// Every other type is text, including editable regions that report their tag name.
const structured = new Set([
    'url',
    'email',
    'tel',
    'password',
    'color',
    'file',
    'hidden',
    'number',
    'range',
    'date',
    'datetime-local',
    'time',
    'month',
    'week',
]);

export function declared(action: ActionSpec): ReadonlyMap<string, string> {
    return new Map(
        (action.constraints ?? []).map((rule) => {
            const [name = '', ...value] = rule.split('=');
            return [name.trim().toLowerCase(), value.join('=').trim()];
        })
    );
}
function length(rules: ReadonlyMap<string, string>, name: string): number | undefined {
    const value = rules.get(name) ?? '';
    return /^\d{1,6}$/u.test(value) ? Number(value) : undefined;
}
// Words separated by spaces, because the privacy filter masks long unbroken tokens.
function sized(size: number, marker?: string): string {
    const start = marker !== undefined && marker.length <= size ? marker + ' ' : '';
    const cut = (start + 'sample '.repeat(Math.ceil(size / 7))).slice(0, size);
    return cut.endsWith(' ') ? cut.slice(0, -1) + '.' : cut;
}
function choice(partition: Partition, value: string, marker?: string): InputChoice {
    const marked = marker !== undefined && value.includes(marker);
    return Object.freeze({ partition, value, ...(marked ? { marker } : {}) });
}
function textValue(rules: ReadonlyMap<string, string>, marker?: string): string {
    const min = length(rules, 'minlength') ?? 0;
    const max = length(rules, 'maxlength') ?? longest;
    const value = marker !== undefined && marker.length <= max ? marker : 'Sample'.slice(0, max);
    return value.length >= min || min > max ? value : sized(Math.min(min, longest), marker);
}

/** A synthetic value that satisfies the declared constraints of a text field. */
export function validInput(action: ActionSpec, marker?: string): InputChoice {
    if (action.kind !== 'fill') throw new Error('Expected a text field');
    const type = action.fieldType ?? '';
    const range = rangeOf(type, declared(action));
    if (range) return choice('valid', range.format(range.typical) ?? '');
    if (type === 'url') return choice('valid', 'https://example.com/');
    if (type === 'color') return choice('valid', '#336699');
    // Values typed into credential or contact fields never carry an ownership proof.
    if (action.sensitive || structured.has(type)) return choice('valid', 'Sample');
    return choice('valid', textValue(declared(action), marker), marker);
}

type Draft = readonly [Partition, string | undefined, string, BoundarySample['expected']];
function rangeDrafts(range: Range, rules: ReadonlyMap<string, string>): readonly Draft[] {
    const { min, max, step, typical, format, half, limit = Infinity } = range;
    const drafts: Draft[] = [];
    const lower = 'min=' + (rules.get('min') ?? '');
    const upper = 'max=' + (rules.get('max') ?? '');
    if (min !== undefined)
        drafts.push(
            ['minimum', format(min), lower, 'accept'],
            ['below-minimum', format(min - step), lower, 'reject']
        );
    if (max !== undefined)
        drafts.push(
            ['maximum', format(max), upper, 'accept'],
            ['above-maximum', format(max + step), upper, 'reject']
        );
    if (range.whole && (drafts.length > 0 || rules.has('step'))) {
        const rule = 'step=' + (rules.get('step') ?? '1 (기본값)');
        const value = typical + half > limit ? typical - half : typical + half;
        drafts.push(['fraction', format(value), rule, 'reject']);
    }
    return drafts;
}
function textDrafts(rules: ReadonlyMap<string, string>, marker?: string): readonly Draft[] {
    const min = length(rules, 'minlength') ?? 0;
    const max = length(rules, 'maxlength') ?? longest;
    const drafts: Draft[] = [];
    if (min > max) return drafts;
    if (min > 0 && min <= longest) {
        const rule = 'minlength=' + String(min);
        drafts.push(['minimum', sized(min, marker), rule, 'accept']);
        if (min > 1) drafts.push(['below-minimum', sized(min - 1, marker), rule, 'reject']);
    }
    if (max > 0 && max < longest) {
        const rule = 'maxlength=' + String(max);
        drafts.push(
            ['maximum', sized(max, marker), rule, 'accept'],
            ['too-long', sized(max + 1, marker), rule, 'reject']
        );
    }
    return drafts;
}

/** Independent samples at the declared limits of one field. Other fields stay valid. */
export function boundaryInputs(action: ActionSpec, marker?: string): readonly BoundarySample[] {
    const rules = declared(action);
    if (action.kind !== 'fill' || action.sensitive || rules.size === 0) return [];
    const type = action.fieldType ?? '';
    const range = rangeOf(type, rules);
    const drafts: Draft[] = [];
    if (range) drafts.push(...(range.contradictory ? [] : rangeDrafts(range, rules)));
    else if (!structured.has(type)) drafts.push(...textDrafts(rules, marker));
    if (rules.has('required')) drafts.push(['empty', '', 'required', 'reject']);
    return drafts
        .flatMap(([partition, value, constraint, expected]) =>
            value === undefined
                ? []
                : [{ input: choice(partition, value, marker), constraint, expected }]
        )
        .slice(0, 6);
}
