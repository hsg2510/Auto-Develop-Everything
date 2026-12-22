import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type { Page } from 'playwright';
import { liveSchema } from '@ade/contracts';
import { LiveBook } from './live.js';
import type { LiveSample } from './monitor.js';
import type { NetworkGuard } from './network.js';

const sampleSchema = z.object({
    version: z.number(),
    busy: z.boolean(),
    awaiting: z.boolean(),
    tickers: z.array(z.number()).max(500),
    live: z.array(z.object({ ...liveSchema.unwrap().shape, path: z.string().max(2000) })).max(200),
});
type Sample = z.infer<typeof sampleSchema>;

/** Undefined while the page is being replaced. */
export async function sample(
    page: Page,
    known: readonly LiveSample[]
): Promise<Sample | undefined> {
    const input: unknown = await page.evaluate((regions) => {
        const monitor = globalThis.window.__ade;
        const waiting = '[aria-busy=true],progress:indeterminate,[role=progressbar]';
        const busy = [...document.querySelectorAll(waiting)].some(
            (el) => el.getClientRects().length > 0 && monitor?.inside(el) !== true
        );
        return {
            ...monitor?.sample([...regions]),
            busy: document.readyState === 'loading' || busy,
        };
    }, known);
    return sampleSchema.safeParse(input).data;
}

interface Progress {
    readonly previous: number | undefined;
    readonly elapsed: number;
    readonly least: number;
}
function still(current: Sample, { previous, elapsed, least }: Progress): boolean {
    // The first entries decide which controls the page has. A silent feed is not waited for.
    if (current.awaiting && elapsed < 1500) return false;
    return !current.busy && current.version === previous && elapsed >= least;
}

/** Waits until the page stands still, apart from the parts that never do. */
export async function settle(
    page: Page,
    network: NetworkGuard,
    book: LiveBook = new LiveBook()
): Promise<boolean> {
    const start = Date.now();
    let limit = 2000;
    let least = 185;
    let previous: number | undefined;
    do {
        await delay(65);
        const url = page.url();
        const current = await sample(page, book.known(url)).catch((): undefined => {
            return;
        });
        book.learn(url, current?.live ?? []);
        const elapsed = Date.now() - start;
        const extra = current === undefined ? 0 : book.watch(url, current.tickers);
        if (extra > 0) {
            least = elapsed + extra;
            limit = least + 1000;
        }
        if (current && still(current, { previous, elapsed, least }) && !network.busy) return true;
        previous = current?.version;
    } while (Date.now() - start < limit && !page.isClosed());
    return false;
}
