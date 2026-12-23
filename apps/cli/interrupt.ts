/** Turns Ctrl+C into a signal, so that work can store its state before the process ends. */
export async function interruptible(
    work: (signal: AbortSignal) => Promise<void> | void
): Promise<void> {
    const abort = new AbortController();
    const cancel = () => {
        abort.abort();
    };
    process.once('SIGINT', cancel);
    process.once('SIGTERM', cancel);
    try {
        await work(abort.signal);
    } finally {
        process.off('SIGINT', cancel);
        process.off('SIGTERM', cancel);
    }
}
