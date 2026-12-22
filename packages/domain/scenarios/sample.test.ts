import { describe, expect, it } from 'vitest';
import { inputSchema, markerSchema, type ActionSpec } from '@ade/contracts';
import { boundaryInputs, closestMarker, markerFor, mentions, validInput } from './index.js';
import { control, field } from './testing/state.js';

const marker = markerFor('run-1', 1);
function typed(fieldType: string, ...constraints: string[]): ActionSpec {
    return field('f', '값', { fieldType, constraints });
}
function samples(action: ActionSpec) {
    return boundaryInputs(action).map(({ input, constraint, expected }) => [
        input.partition,
        input.value,
        constraint,
        expected,
    ]);
}

describe('run markers', () => {
    it('is deterministic, distinct per ordinal and run, and matches the contract', () => {
        const ordinals = Array.from({ length: 2000 }, (_, i) => markerFor('run-1', i));
        expect(new Set(ordinals).size).toBe(2000);
        expect(ordinals.every((item) => markerSchema.safeParse(item).success)).toBe(true);
        expect(markerFor('run-1', 7)).toBe(markerFor('run-1', 7));
        expect(markerFor('run-2', 7)).not.toBe(markerFor('run-1', 7));
    });
    it('survives the text cleaning rules of a page observation', () => {
        // Same rules as the browser adapter: long tokens, digit groups and credential words.
        const identifier = /(?:[\w.+-]+@[\w.-]+|[a-z\d_-]{24,}|(?:\+?\d[.\s()-]*){6,})/giu;
        const words = /otp|token|auth|secret|cookie|session|pass|cc-|tel\b|phone|mail/iu;
        for (let run = 0; run < 3000; run += 1) {
            const item = markerFor('run-' + String(run), run);
            expect(words.test(item), item).toBe(false);
            const row = item + ' 2026-12-22 3';
            expect(row.replaceAll(identifier, '[private]')).toContain(item);
        }
    });
    it.each([-1, 1.5, Number.NaN, 18 ** 6])('refuses ordinal %s', (ordinal) => {
        expect(() => markerFor('run-1', ordinal)).toThrow('Invalid marker ordinal');
    });
    it('does not mistake a longer marker or a word for the same record', () => {
        expect(mentions('row ' + marker + ' 완료', marker)).toBe(true);
        expect(mentions('row ' + marker + 'b', marker)).toBe(false);
        expect(mentions('made-' + marker, marker)).toBe(false);
        expect(mentions(marker + 'b, ' + marker, marker)).toBe(true);
        expect(mentions('', marker)).toBe(false);
    });
});

describe('valid input', () => {
    it.each<[string, string[], string]>([
        ['text', [], 'Sample'],
        ['text', ['maxlength=3'], 'Sam'],
        ['text', ['minlength=10', 'required='], 'sample sam'],
        ['number', [], '1'],
        ['number', ['min=5', 'max=9'], '5'],
        ['number', ['max=-3'], '-3'],
        ['number', ['step=5'], '5'],
        ['number', ['min=2', 'max=10', 'step=3'], '2'],
        ['number', ['max=0'], '0'],
        ['number', ['min=0.1', 'max=0.3', 'step=0.1'], '0.3'],
        ['number', ['min=[private]'], '1'],
        ['date', [], '2030-01-15'],
        ['date', ['max=2020-02-29'], '2020-02-29'],
        ['date', ['min=2031-05-01', 'step=7'], '2031-05-01'],
        ['date', ['min=[private]'], '2030-01-15'],
        ['time', [], '09:00'],
        ['time', ['min=10:30', 'max=11:00'], '10:30'],
        ['time', ['min=10:30:15', 'step=1'], '10:30:15'],
        ['datetime-local', ['max=2026-01-01T00:00'], '2026-01-01T00:00'],
        ['month', ['max=2024-11'], '2024-11'],
        ['week', [], '2030-W03'],
        ['week', ['max=2020-W53'], '2020-W53'],
        ['url', ['required='], 'https://example.com/'],
        ['color', [], '#336699'],
        ['div', [], 'Sample'],
    ])('chooses a permitted %s value for %j', (type, constraints, value) => {
        expect(validInput(typed(type, ...constraints))).toEqual({ partition: 'valid', value });
    });
    it('writes the marker into free text only when the whole marker fits', () => {
        for (const type of ['text', 'textarea', 'search', 'div'])
            expect(validInput(typed(type, 'maxlength=30'), marker)).toEqual({
                partition: 'valid',
                value: marker,
                marker,
            });
        const padded = validInput(typed('text', 'minlength=30', 'maxlength=40'), marker);
        expect(padded.value).toHaveLength(30);
        expect(mentions(padded.value, marker)).toBe(true);
        expect(validInput(typed('text', 'maxlength=8'), marker)).toEqual({
            partition: 'valid',
            value: 'Sample',
        });
        for (const type of ['number', 'date', 'url'])
            expect(validInput(typed(type), marker)).not.toHaveProperty('marker');
        expect(validInput(field('p', '연락처', { sensitive: true }), marker)).not.toHaveProperty(
            'marker'
        );
    });
    it('keeps the marker separate from the filler at every length', () => {
        for (let size = marker.length; size < marker.length + 12; size += 1) {
            const { value } = validInput(typed('text', 'minlength=' + String(size)), marker);
            expect(value).toHaveLength(size);
            expect(mentions(value, marker), value).toBe(true);
        }
    });
    it('applies to text fields only', () => {
        expect(() => validInput(control('b', '저장'))).toThrow('Expected a text field');
    });
});

describe('boundary input', () => {
    it('covers a bounded integer field with independent samples', () => {
        expect(samples(typed('number', 'required=', 'min=1', 'max=99', 'step=1'))).toEqual([
            ['minimum', '1', 'min=1', 'accept'],
            ['below-minimum', '0', 'min=1', 'reject'],
            ['maximum', '99', 'max=99', 'accept'],
            ['above-maximum', '100', 'max=99', 'reject'],
            ['fraction', '1.5', 'step=1', 'reject'],
            ['empty', '', 'required', 'reject'],
        ]);
    });
    it.each<[string, string[], unknown[]]>([
        ['text', [], []],
        ['number', [], []],
        ['text', ['multiple='], []],
        ['number', ['required='], [['empty', '', 'required', 'reject']]],
        [
            'number',
            ['max=3'],
            [
                ['maximum', '3', 'max=3', 'accept'],
                ['above-maximum', '4', 'max=3', 'reject'],
                ['fraction', '1.5', 'step=1 (기본값)', 'reject'],
            ],
        ],
        // The step cannot reach 10, so the largest valid value is 9.
        [
            'number',
            ['min=1', 'max=10', 'step=4'],
            [
                ['minimum', '1', 'min=1', 'accept'],
                ['below-minimum', '-3', 'min=1', 'reject'],
                ['maximum', '9', 'max=10', 'accept'],
                ['above-maximum', '13', 'max=10', 'reject'],
                ['fraction', '1.5', 'step=4', 'reject'],
            ],
        ],
        [
            'number',
            ['min=0.1', 'step=0.1'],
            [
                ['minimum', '0.1', 'min=0.1', 'accept'],
                ['below-minimum', '0', 'min=0.1', 'reject'],
            ],
        ],
        [
            'number',
            ['step=any', 'min=0'],
            [
                ['minimum', '0', 'min=0', 'accept'],
                ['below-minimum', '-1', 'min=0', 'reject'],
            ],
        ],
        ['number', ['min=9', 'max=2'], []],
        ['number', ['min=[private]', 'max=abc'], []],
        [
            'date',
            ['min=2026-03-01'],
            [
                ['minimum', '2026-03-01', 'min=2026-03-01', 'accept'],
                ['below-minimum', '2026-02-28', 'min=2026-03-01', 'reject'],
            ],
        ],
        // There is no time before midnight, so only the limit itself can be tried.
        ['time', ['min=00:00'], [['minimum', '00:00', 'min=00:00', 'accept']]],
        [
            'text',
            ['required=', 'minlength=2', 'maxlength=5'],
            [
                ['minimum', 'sa', 'minlength=2', 'accept'],
                ['below-minimum', 's', 'minlength=2', 'reject'],
                ['maximum', 'sampl', 'maxlength=5', 'accept'],
                ['too-long', 'sample', 'maxlength=5', 'reject'],
                ['empty', '', 'required', 'reject'],
            ],
        ],
        ['text', ['maxlength=99999'], []],
        ['text', ['minlength=9', 'maxlength=2'], []],
        ['url', ['maxlength=5'], []],
    ])('derives only declared limits for %s %j', (type, constraints, expected) => {
        expect(samples(typed(type, ...constraints))).toEqual(expected);
    });
    it('marks accepted long text so that a created record stays attributable', () => {
        const all = boundaryInputs(typed('text', 'maxlength=40'), marker);
        expect(all.map(({ input }) => [input.value.length, input.marker])).toEqual([
            [40, marker],
            [41, marker],
        ]);
        expect(all.every(({ input }) => inputSchema.safeParse(input).success)).toBe(true);
        // No long unbroken token that the privacy filter would mask.
        expect(all.every(({ input }) => !/[a-z\d_-]{24,}/iu.test(input.value))).toBe(true);
    });
    it('never samples credentials, options or buttons', () => {
        const rules = { constraints: ['required=', 'maxlength=5'] };
        expect(boundaryInputs(field('f', '비밀번호', { ...rules, sensitive: true }))).toEqual([]);
        expect(boundaryInputs(control('f', '상태', { ...rules, kind: 'select' }))).toEqual([]);
        expect(boundaryInputs(control('f', '저장', rules))).toEqual([]);
    });
});

const at = (context: string) => ({ ...control('done', '완료 처리'), context });

describe('closestMarker', () => {
    const [project, task] = [markerFor('run', 1), markerFor('run', 2)];
    const page = { dialogs: [] as readonly string[], headings: ['작업실', project] };
    it.each([
        ['section 목록 / tr ' + task, task],
        ['section ' + project + ' / tr ' + task, task],
        ['section ' + task + ' / tr ' + project, project],
        ['section 개요', project],
    ])('%s', (context, expected) => {
        expect(closestMarker(at(context), page, [project, task])).toBe(expected);
    });
    it('prefers an open dialog to the page behind it', () => {
        const dialog = { ...page, dialogs: [task + ' 삭제'] };
        expect(closestMarker(at('dialog'), dialog, [project, task])).toBe(task);
        expect(closestMarker(at('dialog'), page, [])).toBeUndefined();
    });
});
