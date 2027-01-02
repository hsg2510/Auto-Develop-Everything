const ITEMS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8];
const STATUSES: readonly unknown[] = ['passed', 'failed', 'unmeasured', 'na'];

export interface Observation {
    status: 'passed' | 'failed' | 'unmeasured' | 'na';
    evidence: string;
    value?: number;
}

export interface Sample {
    id: string;
    item: number;
    required: boolean;
    control: boolean;
    before: Observation;
    after: Observation;
}

export interface Score {
    passed: number;
    /** Passed and failed samples: the denominator of the score. */
    valid: number;
    unmeasured: number;
    excluded: number;
    /** Unrounded percentage, or null while a sample is unmeasured or none is valid. */
    score: number | null;
}

export interface ItemComparison {
    item: number;
    before: Score;
    after: Score;
    /** Unrounded percentage points, or null if either score is withheld. */
    difference: number | null;
}

export interface Comparison {
    items: ItemComparison[];
    before: number | null;
    after: number | null;
    blockers: string[];
}

/** Scores the same samples before and after a change. Throws a TypeError on invalid samples. */
export function compare(samples: readonly Sample[]): Comparison {
    assertSamples(samples);
    const items = ITEMS.map((item) => compareItem(item, samples));
    return {
        items,
        before: average(items.map(({ before }) => before.score)),
        after: average(items.map(({ after }) => after.score)),
        blockers: samples.flatMap((sample) => blockersOf(sample)),
    };
}

function compareItem(item: number, samples: readonly Sample[]): ItemComparison {
    const own = samples.filter((sample) => sample.item === item);
    const before = scoreOf(own.map((sample) => sample.before));
    const after = scoreOf(own.map((sample) => sample.after));
    const difference =
        before.score === null || after.score === null ? null : after.score - before.score;
    return { item, before, after, difference };
}

function scoreOf(observations: readonly Observation[]): Score {
    const count = (status: Observation['status']) =>
        observations.filter((observation) => observation.status === status).length;
    const passed = count('passed');
    const valid = passed + count('failed');
    const unmeasured = count('unmeasured');
    const score = unmeasured > 0 || valid === 0 ? null : (100 * passed) / valid;
    return { passed, valid, unmeasured, excluded: count('na'), score };
}

function average(scores: readonly (number | null)[]): number | null {
    let total = 0;
    for (const score of scores) {
        if (score === null) return null;
        total += score;
    }
    // Drop floating-point noise first, so that an exact half still rounds up.
    return Math.round(Number(((total / scores.length) * 10).toFixed(6))) / 10;
}

function blockersOf({ id, required, control, before, after }: Sample): string[] {
    const change = `${before.status} → ${after.status}`;
    const lost = before.status === 'passed' && after.status !== 'passed';
    const blockers: string[] = [];
    if (required && (before.status !== 'passed' || after.status !== 'passed')) {
        blockers.push(`${id}: 필수 과제 미통과 (${change})`);
    }
    if (control && lost) blockers.push(`${id}: 대조 과제 악화 (${change})`);
    if (lost && after.status !== 'na') blockers.push(`${id}: 기존 통과 상실 (${change})`);
    return blockers;
}

function assertSamples(samples: unknown): void {
    if (!Array.isArray(samples)) throw new TypeError('samples: 배열이어야 합니다');
    const ids = new Set<unknown>();
    for (const [index, sample] of samples.entries()) {
        const id = assertSample(sample, `samples[${String(index)}]`);
        if (ids.has(id)) throw new TypeError(`samples[${String(index)}].id: 중복된 ID ${id}`);
        ids.add(id);
    }
}

function assertSample(sample: unknown, at: string): string {
    const { id, item, required, control, before, after } = recordOf(sample, at);
    assertText(id, `${at}.id`);
    if (typeof item !== 'number' || !ITEMS.includes(item)) {
        throw new TypeError(`${at}.item: 1부터 8까지의 정수여야 합니다`);
    }
    if (typeof required !== 'boolean') throw new TypeError(`${at}.required: boolean이어야 합니다`);
    if (typeof control !== 'boolean') throw new TypeError(`${at}.control: boolean이어야 합니다`);
    assertObservation(before, `${at}.before`);
    assertObservation(after, `${at}.after`);
    return id;
}

function assertObservation(observation: unknown, at: string): void {
    const fields = recordOf(observation, at);
    if (!STATUSES.includes(fields['status'])) {
        throw new TypeError(`${at}.status: ${STATUSES.join(', ')} 중 하나여야 합니다`);
    }
    assertText(fields['evidence'], `${at}.evidence`);
    if ('value' in fields && !Number.isFinite(fields['value'])) {
        throw new TypeError(`${at}.value: 생략하거나 유한한 수여야 합니다`);
    }
}

function recordOf(value: unknown, at: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null) {
        throw new TypeError(`${at}: 객체여야 합니다`);
    }
    return { ...value };
}

function assertText(value: unknown, at: string): asserts value is string {
    if (typeof value !== 'string' || value.trim() === '') {
        throw new TypeError(`${at}: 비어 있지 않은 문자열이어야 합니다`);
    }
}
