/** Works through the items in order with a fixed number of workers. The first failure ends it. */
export async function inParallel<T>(
    items: readonly T[],
    workers: number,
    work: (item: T) => Promise<void>
): Promise<void> {
    const queue = items.values();
    const worker = async () => {
        for (const item of queue) await work(item);
    };
    await Promise.all(Array.from({ length: Math.min(workers, items.length) }, () => worker()));
}
