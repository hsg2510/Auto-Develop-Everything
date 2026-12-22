import { createHash } from 'node:crypto';

/** Freeze a record that the caller already copied, including nested lists. */
export function sealed<T>(value: T): T {
    if (typeof value !== 'object' || value === null) return value;
    const children: unknown[] = Object.values(value);
    for (const child of children) sealed(child);
    return Object.freeze(value);
}

export function stableId(prefix: string, parts: readonly unknown[]): string {
    const hash = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
    return prefix + '-' + hash.slice(0, 24);
}

/** Lexicographic comparison, the first differing criterion decides. */
export function compare(one: readonly number[], other: readonly number[]): number {
    const index = one.findIndex((value, i) => value !== other[i]);
    return index === -1 ? 0 : (one[index] ?? 0) - (other[index] ?? 0);
}
