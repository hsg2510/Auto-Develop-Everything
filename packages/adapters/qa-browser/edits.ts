import type { DataEdit, Json } from '@ade/contracts';

type Step = DataEdit['at'][number];
interface Edited {
    readonly value: Json;
    readonly changed: boolean;
}
function same(one: Json | undefined, other: Json): boolean {
    return JSON.stringify(one) === JSON.stringify(other);
}
function edit(value: Json, path: readonly Step[], set: Json): Edited {
    const [step, ...rest] = path;
    if (step === undefined) return { value: set, changed: !same(value, set) };
    if (typeof value !== 'object' || value === null) return { value, changed: false };
    let changed = false;
    const inner = (key: string, child: Json): Json => {
        if (step !== '*' && key !== String(step)) return child;
        const result = edit(child, rest, set);
        changed ||= result.changed;
        return result.value;
    };
    const next = Array.isArray(value)
        ? value.map((child, index) => inner(String(index), child))
        : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, inner(key, child)]));
    return { value: next, changed };
}
/** Tells whether anything is different, because an edit of a place that does not exist does nothing. */
export function edited(value: Json, edits: readonly DataEdit[]): Edited {
    let result: Edited = { value, changed: false };
    for (const { at, set } of edits) {
        const next = edit(result.value, at, set);
        result = { value: next.value, changed: result.changed || next.changed };
    }
    return result;
}
