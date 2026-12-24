/**
 * Leaves out groups of items as long as the rest still fails, first large groups and then smaller
 * ones. Begins at the end, because what came after a failure never contributes to it. The result
 * is short, but not always the shortest possible one.
 */
export async function shorten<T>(
    items: readonly T[],
    stillFails: (rest: readonly T[]) => Promise<boolean>
): Promise<readonly T[]> {
    let kept = items.map((item, position) => ({ item, position }));
    // Groups of different sizes can leave the same rest, and every attempt is expensive.
    const tried = new Set<string>();
    for (let width = items.length; width >= 1; width = Math.floor(width / 2)) {
        for (let end = kept.length; end > 0; end -= width) {
            const start = Math.max(0, end - width);
            const rest = [...kept.slice(0, start), ...kept.slice(end)];
            const key = rest.map(({ position }) => position).join(' ');
            if (tried.has(key)) continue;
            tried.add(key);
            if (await stillFails(rest.map(({ item }) => item))) kept = rest;
        }
    }
    return kept.map(({ item }) => item);
}
