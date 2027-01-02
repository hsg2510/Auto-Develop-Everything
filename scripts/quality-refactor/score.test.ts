import { describe, expect, it } from 'vitest';
import { compare, type Observation, type Sample } from './score.js';

type Status = Observation['status'];
const ITEMS = [1, 2, 3, 4, 5, 6, 7, 8];

const observe = (status: Status): Observation => ({ status, evidence: `${status}.log` });

function sample(before: Status, after: Status, rest: Partial<Sample> = {}): Sample {
    return {
        id: 'T-1',
        item: 1,
        required: false,
        control: false,
        before: observe(before),
        after: observe(after),
        ...rest,
    };
}

/** One item of `total` samples, of which the given numbers pass. */
function group(item: number, total: number, before: number, after = before): Sample[] {
    return Array.from({ length: total }, (_, index) =>
        sample(index < before ? 'passed' : 'failed', index < after ? 'passed' : 'failed', {
            id: `T-${String(item)}-${String(index)}`,
            item,
        })
    );
}

describe('ADE-REFACTOR-01 항목별 점수', () => {
    it('ADE-REFACTOR-01 통과와 유효 건수로 점수와 퍼센트포인트 차이를 계산한다', () => {
        const { items } = compare(group(3, 4, 1, 3));
        expect(items.map(({ item }) => item)).toEqual(ITEMS);
        expect(items[2]).toEqual({
            item: 3,
            before: { passed: 1, valid: 4, unmeasured: 0, excluded: 0, score: 25 },
            after: { passed: 3, valid: 4, unmeasured: 0, excluded: 0, score: 75 },
            difference: 50,
        });
    });

    it('ADE-REFACTOR-01 해당 없음은 분모에서 빼고 건수를 남긴다', () => {
        const { items } = compare([...group(1, 2, 1), sample('na', 'na')]);
        expect(items[0]?.after).toEqual({
            passed: 1,
            valid: 2,
            unmeasured: 0,
            excluded: 1,
            score: 50,
        });
    });

    it('ADE-REFACTOR-01 미측정이 남은 쪽만 점수를 보류하고 차이도 보류한다', () => {
        const { items } = compare([...group(1, 1, 1), sample('unmeasured', 'passed')]);
        expect(items[0]).toEqual({
            item: 1,
            before: { passed: 1, valid: 1, unmeasured: 1, excluded: 0, score: null },
            after: { passed: 2, valid: 2, unmeasured: 0, excluded: 0, score: 100 },
            difference: null,
        });
    });

    it.each([{ samples: [] }, { samples: [sample('na', 'na')] }])(
        'ADE-REFACTOR-01 유효 표본이 없으면 0점이 아니라 보류한다 ($samples.length건)',
        ({ samples }) => {
            const { items } = compare(samples);
            expect(items[0]).toMatchObject({
                before: { valid: 0, score: null },
                after: { valid: 0, score: null },
                difference: null,
            });
        }
    );
});

describe('ADE-REFACTOR-01 평균', () => {
    it('ADE-REFACTOR-01 반올림하지 않은 항목 점수의 평균을 소수 첫째 자리로 표시한다', () => {
        const samples = ITEMS.flatMap((item) => (item < 8 ? group(item, 3, 1, 2) : group(8, 1, 1)));
        const result = compare(samples);
        expect(result.items[0]?.before.score).toBeCloseTo(33.3333, 4);
        expect(result).toMatchObject({ before: 41.7, after: 70.8 });
    });

    it('ADE-REFACTOR-01 표본 수가 달라도 항목마다 같은 비중을 둔다', () => {
        const samples = ITEMS.flatMap((item) => (item === 1 ? group(1, 10, 0) : group(item, 1, 1)));
        expect(compare(samples).before).toBe(87.5);
    });

    it('ADE-REFACTOR-01 부동소수점 오차가 있어도 정확한 절반은 올린다', () => {
        // 여섯 항목이 5/12, 두 항목이 0이면 평균은 정확히 31.25다.
        const samples = ITEMS.flatMap((item) => group(item, 12, item <= 6 ? 5 : 0));
        expect(compare(samples).before).toBe(31.3);
    });

    it('ADE-REFACTOR-01 여덟 항목이 모두 확정된 쪽만 평균을 낸다', () => {
        const seven = ITEMS.slice(0, 7).flatMap((item) => group(item, 1, 1));
        expect(compare(seven)).toMatchObject({ before: null, after: null });
        const pending = sample('unmeasured', 'passed', { item: 8 });
        expect(compare([...seven, pending])).toMatchObject({ before: null, after: 100 });
    });
});

describe('ADE-REFACTOR-01 차단', () => {
    const statuses: Status[] = ['passed', 'failed', 'unmeasured', 'na'];
    const pairs = statuses.flatMap((before) => statuses.map((after) => ({ before, after })));
    const blocked = (rest: Partial<Sample>) =>
        pairs
            .filter(({ before, after }) => compare([sample(before, after, rest)]).blockers.length)
            .map(({ before, after }) => `${before} → ${after}`);

    it('ADE-REFACTOR-01 필수 과제는 전후 모두 통과해야 한다', () => {
        const all = pairs.map(({ before, after }) => `${before} → ${after}`);
        expect(blocked({ required: true })).toEqual(
            all.filter((change) => change !== 'passed → passed')
        );
    });

    it('ADE-REFACTOR-01 대조 과제가 통과를 잃으면 차단한다', () => {
        expect(blocked({ control: true })).toEqual([
            'passed → failed',
            'passed → unmeasured',
            'passed → na',
        ]);
    });

    it('ADE-REFACTOR-01 일반 과제도 통과가 실패나 미측정으로 바뀌면 차단한다', () => {
        expect(blocked({})).toEqual(['passed → failed', 'passed → unmeasured']);
    });

    it('ADE-REFACTOR-01 평균이 올라도 해당하는 차단 사유를 모두 남긴다', () => {
        const samples = [
            ...ITEMS.flatMap((item) => group(item, 2, 0, 2)),
            sample('passed', 'failed', { required: true, control: true }),
        ];
        const result = compare(samples);
        expect(result.after).toBeGreaterThan(result.before ?? 100);
        expect(result.blockers).toEqual([
            'T-1: 필수 과제 미통과 (passed → failed)',
            'T-1: 대조 과제 악화 (passed → failed)',
            'T-1: 기존 통과 상실 (passed → failed)',
        ]);
    });

    it('ADE-REFACTOR-01 value는 방향과 기준이 없으므로 판정에 쓰지 않는다', () => {
        const worse = sample('passed', 'passed', {
            control: true,
            before: { ...observe('passed'), value: 1 },
            after: { ...observe('passed'), value: 99 },
        });
        expect(compare([worse]).blockers).toEqual([]);
    });
});

describe('ADE-REFACTOR-01 입력 검증', () => {
    const valid = sample('passed', 'passed');
    const observation = (rest: object) => ({ ...valid, before: { ...valid.before, ...rest } });

    it.each([
        ['samples:', {}],
        ['samples[0]:', [null]],
        ['samples[0].id:', [{ ...valid, id: ' ' }]],
        ['samples[1].id:', [valid, { ...valid, item: 2 }]],
        ['samples[0].item:', [{ ...valid, item: 0 }]],
        ['samples[0].item:', [{ ...valid, item: 9 }]],
        ['samples[0].item:', [{ ...valid, item: 1.5 }]],
        ['samples[0].item:', [{ ...valid, item: '1' }]],
        ['samples[0].required:', [{ ...valid, required: 'false' }]],
        ['samples[0].control:', [{ ...valid, control: undefined }]],
        ['samples[0].after:', [{ ...valid, after: undefined }]],
        ['samples[0].before.status:', [observation({ status: 'skipped' })]],
        ['samples[0].before.evidence:', [observation({ evidence: '' })]],
        ['samples[0].before.value:', [observation({ value: Number.NaN })]],
        ['samples[0].before.value:', [observation({ value: undefined })]],
    ])('ADE-REFACTOR-01 잘못된 입력의 위치를 알린다: %s %j', (at, input) => {
        const run = () => compare(input as Sample[]);
        expect(run).toThrow(TypeError);
        expect(run).toThrow(at);
    });
});
