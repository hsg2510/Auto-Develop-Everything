import type {
    Breach,
    BrowserQaCard,
    BrowserQaControl,
    ExploreAction,
    QaPage,
    QaStep,
    ScreenState,
} from '@ade/contracts';
import type { ExplorerHostPort, InspectingBrowserPort } from '@ade/ports';
import { controlsOf, inScope, signalBreaches } from '@ade/quality';
import { uniqueToken } from '../token.js';
import { ReadingHands } from './hands.js';

export interface VisitParts {
    readonly host: ExplorerHostPort;
    readonly browser: () => InspectingBrowserPort;
    /** The sealed code of the project. */
    readonly folder: string;
    readonly card: BrowserQaCard;
    /** It may carry a token, so it is handed to the browser and to nobody else. */
    readonly entry: string;
    readonly signal: AbortSignal;
}
/** What is known after the start or an action. */
export interface Arrival {
    /** Undefined when nobody could read the screen, or when it is none of the allowed ones. */
    readonly state?: ScreenState;
    readonly controls: readonly BrowserQaControl[];
    /** Invariants that hold no longer and did so before. */
    readonly breaches: readonly Breach[];
    /** What keeps anybody from knowing whether the service is right. */
    readonly problem?: string;
    /** Why the action could not be carried out as a whole. */
    readonly trouble?: string;
    /** A change at another service was refused, which may be the only reason for a breach. */
    readonly hindered: boolean;
    /** The page is none of the allowed ones. Nothing more may be done there. */
    readonly left: boolean;
}
function messageOf(error: unknown): string {
    const message = error instanceof Error ? error.message : '';
    // Nothing can be explored without a browser, and the user has to know why.
    if (message === 'browser-unavailable') throw error;
    return message === '' ? 'failed' : message;
}

/** One isolated browser that is watched after every action. */
export class ExploreVisit {
    readonly #browser: InspectingBrowserPort;
    #state: ScreenState | null = null;
    /** Invariants that were broken already. Later actions are not to blame for them. */
    #standing: ReadonlySet<string> = new Set();
    #signals = 0;
    constructor(private readonly parts: VisitParts) {
        this.#browser = parts.browser();
    }
    async open(start: string): Promise<Arrival> {
        const { entry, card } = this.parts;
        const visit = { entry, path: start, role: card.role, unique: uniqueToken() };
        const opened = await this.#browser.open(visit);
        const reason = opened.status === 'failed' ? opened.reason : undefined;
        const arrival = await this.#arrive(null, reason);
        if (reason === undefined || arrival.breaches.length > 0 || arrival.left) return arrival;
        return { ...arrival, problem: `화면을 열지 못했습니다: ${start} (${reason})` };
    }
    async act(action: ExploreAction): Promise<Arrival> {
        for (const step of action.steps) {
            const trouble = await this.#perform(step);
            if (trouble !== undefined) return this.#arrive(action, `${step.kind}: ${trouble}`);
        }
        return this.#arrive(action);
    }
    capture(): Promise<Uint8Array | undefined> {
        return this.#browser.capture();
    }
    close(): Promise<void> {
        return this.#browser.close();
    }

    /** Why the rest of the action must not follow. */
    async #perform(step: QaStep): Promise<string | undefined> {
        if (this.parts.signal.aborted) return 'cancelled';
        const result = await this.#browser.act(step);
        if (result.status === 'failed') return result.reason;
        const page = await this.#read();
        if (typeof page === 'string') return 'page-unavailable';
        return inScope(this.parts.card, page.path) ? undefined : 'left-scope';
    }
    /** A text tells why nobody can read the page. */
    async #read(): Promise<QaPage | string> {
        try {
            return await this.#browser.read();
        } catch (error) {
            return '화면을 읽지 못했습니다: ' + messageOf(error);
        }
    }
    async #arrive(action: ExploreAction | null, trouble?: string): Promise<Arrival> {
        const { host, folder, signal } = this.parts;
        // The code of the project sees nothing but the allowed screens.
        const first = this.#look(await this.#read(), trouble);
        if (first.left || first.problem !== undefined || first.breaches.length > 0) return first;
        // Every screen has to be looked at. What was seen before tells nothing about it.
        const hands = new ReadingHands(this.#browser);
        const seen = await host.observe(folder, hands, signal);
        // An error may come late, and the page may move on by itself.
        const known = this.#look(await this.#read(), trouble);
        if (known.left || known.problem !== undefined || known.breaches.length > 0) return known;
        if (seen.status === 'failed') return { ...known, problem: 'observe: ' + seen.reason };
        if (!hands.looked)
            return { ...known, problem: 'observe가 화면에서 아무것도 읽지 않았습니다.' };
        const judged = await this.#judge(action, seen.value, trouble === undefined);
        return { ...known, ...judged };
    }
    #look(page: QaPage | string, trouble: string | undefined): Arrival {
        const why = trouble === undefined ? {} : { trouble };
        const nothing = { controls: [], breaches: [], hindered: false, left: false };
        if (typeof page === 'string') return { ...nothing, ...why, problem: page };
        return {
            ...why,
            controls: controlsOf(page.outline),
            breaches: this.#noticed(page),
            hindered: page.signals.some(({ kind }) => kind === 'write-blocked'),
            left: !inScope(this.parts.card, page.path),
        };
    }
    #noticed({ signals }: QaPage): readonly Breach[] {
        const fresh = signals.slice(this.#signals);
        this.#signals = signals.length;
        return signalBreaches(fresh);
    }
    async #judge(
        action: ExploreAction | null,
        after: ScreenState,
        complete: boolean
    ): Promise<Partial<Arrival>> {
        const before = this.#state;
        this.#state = after;
        // The project expects the effect of a whole action.
        if (!complete) return { state: after };
        const { host, folder, card } = this.parts;
        const judged = await host.judge(folder, { before, action, after });
        if (judged.status === 'failed') return { problem: 'judge: ' + judged.reason };
        const names = new Set(card.invariants.map(({ id }) => id));
        const stray = judged.value.find(({ invariant }) => !names.has(invariant));
        if (stray) return { problem: `judge: invariants에 없는 조건입니다: ${stray.invariant}` };
        const breaches = judged.value.filter(({ invariant }) => !this.#standing.has(invariant));
        this.#standing = new Set(judged.value.map(({ invariant }) => invariant));
        return { state: after, breaches };
    }
}
