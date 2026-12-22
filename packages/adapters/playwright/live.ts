import type { LiveRegion } from '@ade/contracts';
import type { LiveSample } from './monitor.js';
import { clean } from './privacy.js';

// A little more than the monitor needs to call a change recurring.
const LEAST = 1900;

/** Pages that differ only in a number are built alike. */
export function pageOf(url: string): string {
    const { pathname, hash } = new URL(url);
    return (pathname + (hash.startsWith('#/') ? hash : '')).replaceAll(/\d+/g, ':n');
}

/** What a run has learned about the pages of one service that change by themselves. */
export class LiveBook {
    readonly #regions = new Map<string, Map<string, LiveSample>>();
    readonly #watched = new Set<string>();

    known(url: string): readonly LiveSample[] {
        return [...(this.#regions.get(pageOf(url))?.values() ?? [])];
    }
    learn(url: string, samples: readonly LiveSample[]): void {
        if (samples.length === 0) return;
        const page = pageOf(url);
        const regions = this.#regions.get(page) ?? new Map<string, LiveSample>();
        for (const sample of samples)
            if (!regions.has(sample.path) && regions.size < 40) regions.set(sample.path, sample);
        this.#regions.set(page, regions);
    }
    /**
     * How long to look at a page once, so that its clocks give themselves away. Two looks between
     * two ticks are equal, so a page with a clock can seem to stand still at first.
     */
    watch(url: string, tickers: readonly number[]): number {
        const page = pageOf(url);
        const fresh = tickers.filter(
            (period) => period <= 2000 && !this.#watched.has(page + ' ' + String(period))
        );
        for (const period of fresh) this.#watched.add(page + ' ' + String(period));
        if (fresh.length === 0) return 0;
        return Math.max(LEAST, ...fresh.map((period) => period * 3.2));
    }
}
export function describeLive(samples: readonly LiveSample[]): readonly LiveRegion[] {
    const regions = samples.map(({ name, source, change }) => ({
        name: clean(name, 100),
        source,
        change,
    }));
    const unique = new Map(regions.map((region) => [JSON.stringify(region), region]));
    return [...unique.values()].slice(0, 20);
}
