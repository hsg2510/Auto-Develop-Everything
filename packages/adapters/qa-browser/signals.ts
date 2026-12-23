import type { QaSignal } from '@ade/contracts';

// A page that fails in a loop must not fill the memory of the caller.
const MOST = 100;
// Chromium reports this for layouts that simply need another round. Nobody notices it.
const harmless = 'ResizeObserver loop';
const unsent = /failed to fetch|networkerror|network error|load failed/iu;

/** What the browser noticed since the visit began. Repetitions are kept once. */
export class SignalLog {
    readonly #signals: QaSignal[] = [];
    #refused = false;
    constructor(private readonly hide: (text: string) => string) {}
    get all(): readonly QaSignal[] {
        return [...this.#signals];
    }
    has(kind: QaSignal['kind']): boolean {
        return this.#signals.some((signal) => signal.kind === kind);
    }
    pageError(message: string): void {
        const line = message.trim().split('\n')[0] ?? '';
        // The page only reports what this adapter has done to its request.
        if (line.startsWith(harmless) || (this.#refused && unsent.test(line))) return;
        this.#add('page-error', line === '' ? 'Error' : line);
    }
    serverError(detail: string): void {
        this.#add('server-error', detail);
    }
    writeBlocked(detail: string): void {
        this.#refused = true;
        this.#add('write-blocked', detail);
    }
    /** A request was refused that is no write. */
    refused(): void {
        this.#refused = true;
    }
    #add(kind: QaSignal['kind'], raw: string): void {
        const detail = this.hide(raw).slice(0, 300);
        const known = this.#signals.some((item) => item.kind === kind && item.detail === detail);
        if (!known && this.#signals.length < MOST) this.#signals.push({ kind, detail });
    }
}
