/** Ordered values of a number, date or time field, counted in whole units. */
export interface Range {
    readonly min?: number;
    // Largest value that the step can actually reach.
    readonly max?: number;
    // The declared maximum, which the step may skip.
    readonly limit?: number;
    readonly step: number;
    readonly typical: number;
    // Only number fields with an integer step reject fractions.
    readonly whole: boolean;
    readonly half: number;
    readonly contradictory: boolean;
    // Undefined when the value cannot be written in this field, such as 25:00.
    readonly format: (value: number) => string | undefined;
}
interface Scale {
    readonly parse: (text: string) => number | undefined;
    readonly format: (value: number) => string | undefined;
    // Default step in units, and the units in one declared step.
    readonly step: number;
    readonly factor: number;
    readonly typical: number;
}

const day = 86_400_000;
function utc(value: number, end: number): string | undefined {
    const date = new Date(value);
    const year = Number.isNaN(date.getTime()) ? 0 : date.getUTCFullYear();
    return year < 1 || year > 9999 ? undefined : date.toISOString().slice(0, end);
}
function instant(text: string, suffix: string, unit: number): number | undefined {
    const value = Date.parse(text + suffix);
    return Number.isNaN(value) ? undefined : value / unit;
}
const date: Scale = {
    parse: (text) =>
        /^\d{4}-\d{2}-\d{2}$/u.test(text) ? instant(text, 'T00:00Z', day) : undefined,
    format: (value) => utc(value * day, 10),
    step: 1,
    factor: 1,
    typical: Date.UTC(2030, 0, 15) / day,
};
const moment: Scale = {
    parse: (text) =>
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/u.test(text)
            ? instant(text, 'Z', 1000)
            : undefined,
    format: (value) => utc(value * 1000, value % 60 === 0 ? 16 : 19),
    step: 60,
    factor: 1,
    typical: Date.UTC(2030, 0, 15, 9) / 1000,
};
const time: Scale = {
    parse: (text) =>
        /^\d{2}:\d{2}(?::\d{2})?$/u.test(text)
            ? instant('1970-01-01T' + text, 'Z', 1000)
            : undefined,
    format: (value) =>
        value < 0 || value >= 86_400
            ? undefined
            : utc(value * 1000, value % 60 === 0 ? 16 : 19)?.slice(11),
    step: 60,
    factor: 1,
    typical: 9 * 3600,
};
const month: Scale = {
    parse: (text) => {
        const match = /^(\d{4})-(0[1-9]|1[0-2])$/u.exec(text);
        return match ? Number(match[1]) * 12 + Number(match[2]) - 1 : undefined;
    },
    format: (value) =>
        utc(Date.UTC(Math.floor(value / 12), value - Math.floor(value / 12) * 12), 7),
    step: 1,
    factor: 1,
    typical: 2030 * 12,
};
// Weeks are counted from Monday 5 January 1970. Week 1 always contains 4 January.
function firstWeek(year: number): number {
    return Math.floor((Date.UTC(year, 0, 4) / day - 4) / 7);
}
const week: Scale = {
    parse: (text) => {
        const match = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/u.exec(text);
        return match ? firstWeek(Number(match[1])) + Number(match[2]) - 1 : undefined;
    },
    format: (value) => {
        // The year of a week is the year of its Thursday.
        const year = new Date((value * 7 + 7) * day).getUTCFullYear();
        const number = value - firstWeek(year) + 1;
        return String(year) + '-W' + String(number).padStart(2, '0');
    },
    step: 1,
    factor: 1,
    typical: firstWeek(2030) + 2,
};
const scales: Readonly<Record<string, Scale>> = {
    date,
    'datetime-local': moment,
    time,
    month,
    week,
};

function decimals(text: string): number {
    return /^-?\d+\.(\d+)$/u.exec(text)?.[1]?.length ?? 0;
}
/** Decimal limits are counted in the smallest declared fraction to avoid rounding errors. */
function numeric(rules: ReadonlyMap<string, string>): Scale {
    const digits = ['min', 'max', 'step'].map((name) => decimals(rules.get(name) ?? ''));
    const places = Math.min(8, Math.max(1, ...digits));
    const factor = 10 ** places;
    return {
        parse: (text) => {
            const value = Math.round(Number(text) * factor);
            return /^-?\d+(?:\.\d+)?$/u.test(text) && Number.isSafeInteger(value)
                ? value
                : undefined;
        },
        format: (value) =>
            Number.isSafeInteger(value)
                ? String(Number((value / factor).toFixed(places)))
                : undefined,
        step: factor,
        factor,
        typical: factor,
    };
}

function aligned(value: number, base: number, step: number, round: 'up' | 'down'): number {
    const count = (value - base) / step;
    return base + (round === 'up' ? Math.ceil(count) : Math.floor(count)) * step;
}
function stepOf(scale: Scale, declared: string | undefined): number {
    const value = Math.round(Number(declared) * scale.factor);
    return Number.isSafeInteger(value) && value > 0 ? value : scale.step;
}

/** Undefined for field types without an order, such as plain text. */
export function rangeOf(type: string, rules: ReadonlyMap<string, string>): Range | undefined {
    const number = type === 'number' || type === 'range';
    const scale = number ? numeric(rules) : scales[type];
    if (!scale) return;
    const min = scale.parse(rules.get('min') ?? '');
    const limit = scale.parse(rules.get('max') ?? '');
    const step = stepOf(scale, rules.get('step'));
    const base = min ?? 0;
    const max = aligned(limit ?? Infinity, base, step, 'down');
    const start = aligned(Math.max(scale.typical, min ?? scale.typical), base, step, 'up');
    const contradictory = min !== undefined && max < min;
    return {
        ...(min === undefined ? {} : { min }),
        ...(limit === undefined ? {} : { max, limit }),
        step,
        typical: contradictory ? base : Math.min(start, max),
        whole: number && rules.get('step') !== 'any' && step % scale.factor === 0,
        half: scale.factor / 2,
        contradictory,
        format: scale.format,
    };
}
