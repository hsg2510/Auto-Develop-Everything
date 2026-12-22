import type { LiveRegion } from '@ade/contracts';

/** A region that changes by itself, and where to find it when the page is opened again. */
export interface LiveSample extends LiveRegion {
    readonly path: string;
}
export interface PageSample {
    /** Counts changes outside of live regions. */
    readonly version: number;
    /** Periods in milliseconds of what will run again without anybody asking for it. */
    readonly tickers: readonly number[];
    /** A feed that had entries before is still without any. */
    readonly awaiting: boolean;
    readonly live: readonly LiveSample[];
}
interface Bursts {
    readonly first: number;
    last: number;
    count: number;
    streamed: number;
    added: number;
    shortest: number;
    longest: number;
}
declare global {
    interface Window {
        readonly __ade?: PageMonitor;
    }
}

/**
 * Runs inside the page from its first script on, so it must not refer to anything outside of
 * the class. It separates clocks and feeds from the changes that follow an action.
 */
export class PageMonitor {
    #version = 0;
    #actedAt = -Infinity;
    #streamedAt = -Infinity;
    readonly #timers = new Map<unknown, number>();
    readonly #streams = new Set<EventSource>();
    readonly #bursts = new Map<Element, Bursts>();
    readonly #live = new Map<Element, Omit<LiveSample, 'path' | 'name'>>();
    readonly #contexts = new WeakMap<Element, string>();
    #frames = { start: 0, last: 0, count: 0, before: 0 };

    constructor() {
        this.#watchTimers();
        this.#watchStreams();
        this.#watchChanges();
        this.#watchDrawing();
        // Whatever a person starts is a result. Counting begins anew after every input.
        for (const type of ['pointerdown', 'keydown', 'input'])
            globalThis.addEventListener(type, this.#act, { capture: true, passive: true });
    }

    sample(known: readonly LiveSample[]): PageSample {
        for (const { path, source, change } of known) {
            const root = document.querySelector(path);
            if (root && this.#separable(root) && !this.inside(root))
                this.#live.set(root, { source, change });
        }
        for (const root of this.#live.keys()) if (!root.isConnected) this.#live.delete(root);
        const open = [...this.#streams].filter((stream) => stream.readyState !== 2);
        const feeds = [...this.#live].filter(([, { source }]) => source === 'stream');
        return {
            version: this.#version,
            awaiting:
                open.length > 0 &&
                feeds.some(
                    ([root]) => root.childElementCount === 0 && root.textContent.trim() === ''
                ),
            tickers: [...this.#timers.values(), ...open.map(() => 1000)],
            live: [...this.#live].map(([root, kind]) => ({
                ...kind,
                path: this.#path(root),
                name: this.#name(root),
            })),
        };
    }
    /** How a canvas is drawn on. Undefined before its first use and when a worker draws. */
    techniqueOf(canvas: Element): string | undefined {
        return this.#contexts.get(canvas);
    }
    /** Whether something on the page is redrawn with every frame. */
    get animated(): boolean {
        const { last, count, before } = this.#frames;
        return performance.now() - last < 250 && Math.max(count, before) >= 8;
    }
    inside(element: Element): boolean {
        for (const root of this.#live.keys()) if (root.contains(element)) return true;
        return false;
    }

    readonly #act = () => {
        this.#actedAt = performance.now();
        this.#bursts.clear();
    };
    #replace(name: 'setInterval' | 'clearInterval', value: unknown): void {
        Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    }
    #watchTimers(): void {
        const start = globalThis.setInterval.bind(globalThis);
        const stop = globalThis.clearInterval.bind(globalThis);
        this.#replace('setInterval', (run: () => void, period?: number, ...rest: []) => {
            const timer = start(run, period, ...rest);
            this.#timers.set(timer, period ?? 0);
            return timer;
        });
        this.#replace('clearInterval', (timer: number | undefined) => {
            this.#timers.delete(timer);
            stop(timer);
        });
    }
    #watchDrawing(): void {
        const canvas = HTMLCanvasElement.prototype;
        this.#wrap(canvas, 'getContext', (element, [kind]) => {
            const technique = kind === '2d' ? '2d' : 'webgl';
            if (element instanceof Element && typeof kind === 'string' && kind !== 'bitmaprenderer')
                this.#contexts.set(element, technique);
        });
        this.#wrap(globalThis, 'requestAnimationFrame', () => {
            const now = performance.now();
            const { start, count, before } = this.#frames;
            const next = now - start > 400;
            this.#frames = next
                ? { start: now, last: now, count: 1, before: now - start > 1000 ? 0 : count }
                : { start, last: now, count: count + 1, before };
        });
    }
    #wrap(owner: object, name: string, note: (self: unknown, args: unknown[]) => void): void {
        const original: unknown = Reflect.get(owner, name);
        if (typeof original !== 'function') return;
        const value: unknown = new Proxy(original, {
            apply: (target, self, args: unknown[]) => {
                note(self, args);
                const result: unknown = Reflect.apply(target, self, args);
                return result;
            },
        });
        Object.defineProperty(owner, name, { value, configurable: true, writable: true });
    }
    #watchStreams(): void {
        const arrived = () => {
            this.#streamedAt = performance.now();
        };
        const value = new Proxy(globalThis.EventSource, {
            construct: (target, [url, options]: [string, EventSourceInit?]) => {
                const stream = new target(url, options);
                const listen = stream.addEventListener.bind(stream);
                listen('message', arrived);
                // Registered first, so the page changes after the arrival was noted.
                const add = (type: string, ...rest: [EventListener, boolean?]) => {
                    listen(type, arrived);
                    listen(type, ...rest);
                };
                Object.defineProperty(stream, 'addEventListener', { value: add });
                this.#streams.add(stream);
                return stream;
            },
        });
        Object.defineProperty(globalThis, 'EventSource', { value, configurable: true });
    }
    #watchChanges(): void {
        const states = ['hidden', 'disabled', 'open'];
        const aria = ['expanded', 'selected', 'checked', 'busy'].map((name) => 'aria-' + name);
        new MutationObserver((records) => {
            this.#record(records);
        }).observe(document, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: [...states, ...aria],
        });
    }
    #record(records: readonly MutationRecord[]): void {
        const changed = new Map<Element, number>();
        for (const { target, addedNodes, removedNodes } of records) {
            const element = target instanceof Element ? target : target.parentElement;
            if (!element || this.inside(element)) continue;
            const added = addedNodes.length - removedNodes.length;
            changed.set(element, (changed.get(element) ?? 0) + added);
        }
        if (changed.size > 0) this.#version++;
        for (const [element, added] of changed) this.#burst(element, added);
    }
    #burst(element: Element, added: number): void {
        const now = performance.now();
        const known = this.#bursts.get(element);
        if (!known) {
            const start = { first: now, last: now, count: 1, streamed: 0, added };
            this.#bursts.set(element, { ...start, shortest: Infinity, longest: 0 });
            return;
        }
        const gap = now - known.last;
        if (gap < 30) return;
        known.last = now;
        known.count++;
        known.added += added;
        known.shortest = Math.min(known.shortest, gap);
        known.longest = Math.max(known.longest, gap);
        if (now - this.#streamedAt < 50) known.streamed++;
        if (this.#recurring(known, now) && this.#separable(element)) this.#separate(element, known);
    }
    // Loading in a few steps is not recurring: its steps are few and come at uneven times.
    #recurring({ first, count, streamed, shortest, longest }: Bursts, now: number): boolean {
        const span = now - first;
        if (span < (now - this.#actedAt < 10_000 ? 1700 : 1200)) return false;
        return streamed >= 2 || count >= 8 || (count >= 3 && longest <= shortest * 2.5);
    }
    // Most of the page cannot be left out, whatever it does.
    #separable(element: Element): boolean {
        if (element.matches('html,body,main,[role=main],h1') || element.querySelector('main,h1'))
            return false;
        const own = this.#controls(element);
        return own <= 4 || own < this.#controls(document) * 0.6;
    }
    /** Equal controls of many entries count once. */
    #controls(root: ParentNode): number {
        const found = [...root.querySelectorAll('a,button,input,select,textarea')];
        return new Set(found.map((el) => el.localName + el.textContent.replaceAll(/\d+/g, '')))
            .size;
    }
    #separate(element: Element, { streamed, count, added }: Bursts): void {
        for (const root of this.#live.keys()) if (element.contains(root)) this.#live.delete(root);
        const ticking = this.#timers.size > 0 ? 'timer' : 'unknown';
        const source = streamed * 2 >= count - 1 ? 'stream' : ticking;
        this.#live.set(element, { source, change: added >= 2 ? 'append' : 'replace' });
        this.#bursts.delete(element);
    }

    #path(element: Element): string {
        const steps: string[] = [];
        const top = document.documentElement;
        for (let node = element; node !== top; node = node.parentElement ?? top) {
            const id = '#' + CSS.escape(node.id);
            if (node.id !== '' && document.querySelectorAll(id).length === 1) {
                steps.unshift(id);
                break;
            }
            const name = node.localName;
            const same = [...(node.parentElement?.children ?? [])].filter(
                (other) => other.localName === name
            );
            steps.unshift(CSS.escape(name) + `:nth-of-type(${String(same.indexOf(node) + 1)})`);
        }
        return steps.join('>');
    }
    #name(element: Element): string {
        const group = element.closest('[aria-label],section,article,aside');
        const heading = group?.querySelector('h2,h3,h4,legend')?.textContent;
        const label = element.getAttribute('aria-label') ?? group?.getAttribute('aria-label');
        const own = element.id || (element.getAttribute('role') ?? element.localName);
        return (label ?? heading ?? own).replaceAll(/\s+/g, ' ').trim().slice(0, 100);
    }
}
/** Source of the script that every page and frame runs first. */
export const monitorScript =
    "Object.defineProperty(globalThis,'__ade',{value:new (" + PageMonitor.toString() + ')()});';
