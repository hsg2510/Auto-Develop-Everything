import {
    runCardSchema,
    type InterventionRecord,
    type ProblemReport,
    type ReportView,
    type RunCard,
} from '@ade/contracts';
import { readMap, readRun, Refusal, send, wordsFor } from './api.js';
import { FrameReader, type Frame } from './frames.js';

const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 5000;
// The map of a large service is a few megabytes. Live numbers come with the stream.
const REFRESH_MS = 2000;

export interface FeedState {
    readonly link: 'connecting' | 'live' | 'lost' | 'ended' | 'refused';
    readonly run: RunCard | null;
    readonly view: ReportView | null;
    readonly requests: readonly InterventionRecord[];
    // Why the last order was not carried out.
    readonly problem: ProblemReport | null;
    readonly error: string | null;
}
export function pause(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        signal.addEventListener('abort', done);
    });
}

/** A call, because the answer changes while something is awaited. */
export function isClosed({ aborted }: AbortSignal): boolean {
    return aborted;
}

/** Follows one run. A lost connection continues after the last event that arrived. */
export class RunFeed {
    #state: FeedState = {
        link: 'connecting',
        run: null,
        view: null,
        requests: [],
        problem: null,
        error: null,
    };
    readonly #listeners = new Set<() => void>();
    readonly #closed = new AbortController();
    #last = 0;
    // Counts the reasons to load again.
    #asked = 0;
    #loading = false;
    constructor(private readonly runId: string) {}

    readonly subscribe = (listener: () => void): (() => void) => {
        this.#listeners.add(listener);
        return () => {
            this.#listeners.delete(listener);
        };
    };
    readonly snapshot = (): FeedState => this.#state;
    /** Starts following. A feed that was closed stays closed. */
    open(): () => void {
        void this.#follow(this.#closed.signal);
        return () => {
            this.#closed.abort();
        };
    }
    /** Shows the effect of an order before the next event of the run. */
    refresh(): void {
        void this.#load(this.#closed.signal);
    }
    #set(change: Partial<FeedState>): void {
        this.#state = { ...this.#state, ...change };
        for (const listener of this.#listeners) listener();
    }
    async #follow(signal: AbortSignal): Promise<void> {
        let wait = FIRST_WAIT_MS;
        while (!isClosed(signal)) {
            const before = this.#last;
            try {
                if (await this.#read(signal)) {
                    this.#set({ link: 'ended' });
                    return;
                }
            } catch (error) {
                if (isClosed(signal)) return;
                if (error instanceof Refusal && !error.retryable) {
                    this.#set({ link: 'refused', error: error.message });
                    return;
                }
            }
            this.#set({ link: 'lost' });
            if (this.#last > before) wait = FIRST_WAIT_MS;
            await pause(wait, signal);
            wait = Math.min(wait * 2, LONGEST_WAIT_MS);
        }
    }
    /** Returns true when the run is over, false when the connection ended before that. */
    async #read(signal: AbortSignal): Promise<boolean> {
        const headers = { 'Last-Event-ID': String(this.#last) };
        const { body } = await send(`runs/${this.runId}/events`, { headers, signal });
        if (!body) return false;
        this.#set({ link: 'live', error: null });
        const frames = new FrameReader();
        const reader = body.pipeThrough(new TextDecoderStream()).getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return false;
            for (const frame of frames.push(value)) {
                if (frame.event === 'end') return true;
                this.#take(frame, signal);
            }
        }
    }
    #take({ event, data, id }: Frame, signal: AbortSignal): void {
        if (id !== null) this.#last = id;
        if (event === 'reset') this.#last = 0;
        if (event !== 'run') return;
        this.#set({ run: runCardSchema.parse(JSON.parse(data)) });
        void this.#load(signal);
    }
    /** Loads what the stream does not carry. Changes that arrive meanwhile lead to one more turn. */
    async #load(signal: AbortSignal): Promise<void> {
        this.#asked++;
        if (this.#loading) return;
        this.#loading = true;
        try {
            for (let served = 0; served < this.#asked && !isClosed(signal); ) {
                served = this.#asked;
                const { run, requests, problem } = await readRun(this.runId, signal);
                this.#set({ run, requests, problem });
                if (this.#state.view?.revision !== run.revision)
                    this.#set({ view: await readMap(run, signal), error: null });
                if (served < this.#asked) await pause(REFRESH_MS, signal);
            }
        } catch (error) {
            if (!isClosed(signal)) this.#set({ error: wordsFor(error) });
        } finally {
            this.#loading = false;
        }
    }
}
