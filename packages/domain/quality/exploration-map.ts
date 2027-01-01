import { createHash } from 'node:crypto';
import type { ExploreAction, ExploreHistory } from '@ade/contracts';

// Older entries make room, so that a cached file stays small.
const MOST = 20_000;

interface Screen {
    /** What the screen offered when it was seen last. */
    offered: readonly string[];
    readonly tried: Set<string>;
    /** Where an action has led the last time. */
    readonly leads: Map<string, string>;
}
function keyOf(screen: string, action: string): string {
    return createHash('sha256')
        .update(JSON.stringify([screen, action]))
        .digest('hex')
        .slice(0, 24);
}
/** The same numbers for the same seed, from 0 up to but not including 1. */
export function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d_2b_79_f5) >>> 0;
        let mixed = Math.imul(state ^ (state >>> 15), state | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 0x1_00_00_00_00;
    };
}

/** Remembers what was tried on which screen and decides what comes next. */
export class ExplorationMap {
    readonly #screens = new Map<string, Screen>();
    readonly #counts: Map<string, number>;
    constructor(
        history: ExploreHistory,
        private readonly random: () => number
    ) {
        this.#counts = new Map(history.tries.map(({ key, count }) => [key, count]));
    }
    /** Undefined when nothing new can be reached from here. */
    choose(name: string, actions: readonly ExploreAction[]): ExploreAction | undefined {
        const screen = this.#screen(name);
        screen.offered = actions.map(({ id }) => id);
        const fresh = actions.filter(({ id }) => !screen.tried.has(id));
        if (fresh.length > 0) return this.#rarest(name, fresh);
        const way = this.#way(name);
        return actions.find(({ id }) => id === way);
    }
    /** `arrived` is undefined when nobody knows where the action has led. */
    record(name: string, action: string, arrived?: string): void {
        const screen = this.#screen(name);
        screen.tried.add(action);
        if (arrived === undefined) screen.leads.delete(action);
        else screen.leads.set(action, arrived);
        const key = keyOf(name, action);
        const count = (this.#counts.get(key) ?? 0) + 1;
        // The entry moves to the end, where the latest ones stand.
        this.#counts.delete(key);
        this.#counts.set(key, count);
    }
    get history(): ExploreHistory {
        const tries = [...this.#counts].slice(-MOST).map(([key, count]) => ({ key, count }));
        return { version: 1, tries };
    }
    get screens(): readonly { screen: string; tried: number; untried: number }[] {
        return [...this.#screens].map(([screen, state]) => ({
            screen,
            tried: state.tried.size,
            untried: this.#untried(state),
        }));
    }

    #screen(name: string): Screen {
        const known = this.#screens.get(name);
        if (known) return known;
        const screen: Screen = { offered: [], tried: new Set(), leads: new Map() };
        this.#screens.set(name, screen);
        return screen;
    }
    #untried({ offered, tried }: Screen): number {
        return offered.filter((id) => !tried.has(id)).length;
    }
    /** Earlier runs count as well. Chance decides between equals. */
    #rarest(name: string, actions: readonly ExploreAction[]): ExploreAction | undefined {
        const counts = actions.map(({ id }) => this.#counts.get(keyOf(name, id)) ?? 0);
        const least = Math.min(...counts);
        const rarest = actions.filter((_, index) => counts[index] === least);
        return rarest[Math.floor(this.random() * rarest.length)];
    }
    /** First action on the shortest known way to a screen that still has something to try. */
    #way(from: string): string | undefined {
        const { offered, leads } = this.#screen(from);
        const seen = new Set([from]);
        let front = [...leads]
            .filter(([action]) => offered.includes(action))
            .map(([first, screen]) => ({ first, screen }));
        while (front.length > 0) {
            const next: typeof front = [];
            for (const { first, screen } of front) {
                if (seen.has(screen)) continue;
                seen.add(screen);
                const state = this.#screen(screen);
                if (this.#untried(state) > 0) return first;
                for (const further of state.leads.values()) next.push({ first, screen: further });
            }
            front = next;
        }
        return undefined;
    }
}
