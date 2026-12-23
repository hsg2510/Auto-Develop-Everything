import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from 'playwright';
import type { VisitGuard } from './guard.js';

// Longer than the pause that a search field or an automatic save usually makes.
const QUIET = 300;
const LIMIT = 5000;
const SAVING = 10_000;
const PACE = 50;

/** A page that is busy with itself answers no question. The caller must not wait for it. */
export async function bounded<T>(work: Promise<T>, milliseconds: number): Promise<T> {
    const timer = new AbortController();
    const expired = delay(milliseconds, undefined, { signal: timer.signal }).then(() => {
        throw new Error('page-unresponsive');
    });
    // Whichever loses the race must not count as an unhandled failure.
    expired.catch(() => {
        /* Cleared below. */
    });
    work.catch(() => {
        /* Reported through the race. */
    });
    try {
        return await Promise.race([work, expired]);
    } finally {
        timer.abort();
    }
}

/** Undefined while the page changes or is being replaced by another one. */
async function markOf(page: Page): Promise<string | undefined> {
    try {
        const sample = await bounded(
            page.evaluate(() => globalThis.window.__adeQa?.sample()),
            1000
        );
        return sample?.busy === false ? sample.mark : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Waits until the page has nothing under way and stands still for a moment. A page that never
 * does, such as one with a clock, is left as it is after a while.
 */
export async function settle(visit: {
    readonly page: Page;
    readonly guard: VisitGuard;
}): Promise<void> {
    const started = Date.now();
    let since = started;
    let previous: string | undefined;
    for (;;) {
        await delay(PACE);
        const mark = await markOf(visit.page);
        const now = Date.now();
        if (mark === undefined || mark !== previous || visit.guard.busy) since = now;
        previous = mark;
        if (now - since >= QUIET) return;
        if (now - started >= (visit.guard.saving ? SAVING : LIMIT)) return;
    }
}
