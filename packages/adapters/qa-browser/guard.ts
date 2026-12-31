import type {
    BrowserContext,
    Page,
    Request,
    Response,
    Route,
    WebError,
    WebSocketRoute,
} from 'playwright';
import { owns, permitted, routeOf, serves, type Home } from './addresses.js';
import type { Disturbance } from './fault.js';
import type { SignalLog } from './signals.js';

/** Rejects when the address leads to a private network. */
export type Reachable = (url: URL) => Promise<void>;
interface Pending {
    readonly since: number;
    readonly write: boolean;
    answered: boolean;
}
// A longer request is a connection that is kept open. Only a write without an answer may take
// more time, because leaving the page would undo it.
const PATIENCE = 5000;
const SAVING = 10_000;
const endless = new Set(['eventsource', 'websocket', 'ping', 'media']);

/** Undefined for frames and for a new tab that has not been announced yet. */
function mainPage(request: Request): Page | undefined {
    try {
        const frame = request.frame();
        return frame.parentFrame() === null ? frame.page() : undefined;
    } catch {
        return undefined;
    }
}
function gone(request: Request): boolean {
    return mainPage(request)?.isClosed() ?? false;
}
/** A development server prepares its modules again and reloads the page by itself. */
function preparing(url: URL, status: number): boolean {
    return status === 504 && url.pathname.includes('/.vite/');
}

export interface GuardParts {
    readonly home: Home;
    readonly signals: SignalLog;
    readonly hide: (text: string) => string;
    readonly reachable: Reachable | undefined;
    readonly disturbance: Disturbance;
}
/** Decides which requests a visit may send, and knows which of them are still under way. */
export class VisitGuard {
    readonly #pending = new Map<Request, Pending>();
    readonly #statuses = new WeakMap<Page, number>();
    readonly #destinations = new WeakMap<Page, string>();
    readonly #disturbance: Disturbance;
    private readonly home: Home;
    private readonly signals: SignalLog;
    private readonly hide: (text: string) => string;
    private readonly reachable: Reachable | undefined;
    constructor({ home, signals, hide, reachable, disturbance }: GuardParts) {
        this.home = home;
        this.signals = signals;
        this.hide = hide;
        this.reachable = reachable;
        this.#disturbance = disturbance;
    }
    async install(context: BrowserContext): Promise<void> {
        context.on('request', (request) => {
            this.#begin(request);
        });
        context.on('response', (response) => {
            this.#answered(response);
        });
        const end = (request: Request) => {
            this.#follow(request);
            this.#pending.delete(request);
        };
        context.on('requestfinished', end);
        context.on('requestfailed', end);
        context.on('weberror', (error: WebError) => {
            this.signals.pageError(error.error().message);
        });
        await context.route('**/*', (route) => this.#judge(route));
        await context.routeWebSocket(/.*/u, (socket) => this.#connect(socket));
    }
    get busy(): boolean {
        return this.#waiting(() => true);
    }
    /** A change is on its way, and nobody knows yet whether the service has accepted it. */
    get saving(): boolean {
        return this.#waiting(({ write, answered }) => write && !answered);
    }
    /** Status of the document in the main frame since `forget`. */
    status(page: Page): number | undefined {
        return this.#statuses.get(page);
    }
    /** Where the main frame was sent last, even if it never arrived. */
    destination(page: Page): string | undefined {
        return this.#destinations.get(page);
    }
    /** The main frame is on its way to another service that does not answer. */
    leaving(page: Page): boolean {
        return [...this.#pending.keys()].some(
            (request) =>
                request.isNavigationRequest() &&
                mainPage(request) === page &&
                !owns(this.home, request.url())
        );
    }
    forget(page: Page): void {
        this.#statuses.delete(page);
        this.#destinations.delete(page);
    }

    #waiting(condition: (pending: Pending) => boolean): boolean {
        const now = Date.now();
        return [...this.#pending].some(([request, pending]) => {
            const patience = pending.write && !pending.answered ? SAVING : PATIENCE;
            return now - pending.since < patience && condition(pending) && !gone(request);
        });
    }
    #begin(request: Request): void {
        this.#follow(request);
        const own = serves(this.home, new URL(request.url()));
        const main = request.isNavigationRequest() && !this.#framed(request);
        if (endless.has(request.resourceType()) || !(own || main)) return;
        const write = !['GET', 'HEAD', 'OPTIONS'].includes(request.method());
        this.#pending.set(request, { since: Date.now(), write, answered: false });
    }
    #framed(request: Request): boolean {
        try {
            return request.frame().parentFrame() !== null;
        } catch {
            return false;
        }
    }
    #follow(request: Request): void {
        const page = request.isNavigationRequest() ? mainPage(request) : undefined;
        if (page) this.#destinations.set(page, request.url());
    }
    #answered(response: Response): void {
        const request = response.request();
        const pending = this.#pending.get(request);
        if (pending) pending.answered = true;
        const status = response.status();
        const page = request.isNavigationRequest() ? mainPage(request) : undefined;
        if (page) this.#statuses.set(page, status);
        const url = new URL(response.url());
        if (status < 500 || !serves(this.home, url) || preparing(url, status)) return;
        this.signals.serverError(
            `${request.method()} ${routeOf(url, this.hide)} → ${String(status)}`
        );
    }
    async #judge(route: Route): Promise<void> {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        try {
            if (!permitted(this.home, method, url)) {
                this.signals.writeBlocked(`${method} ${url.host}`);
                // With any other code the page itself would be replaced by an error page.
                await route.abort('aborted');
                return;
            }
            if (!(await this.#allowed(url))) await route.abort('aborted');
            else if (this.#disturbance.meets(request)) await this.#disturbance.answer(route);
            else await route.continue();
        } catch {
            /* The page has gone together with its request. */
        }
    }
    async #allowed(url: URL): Promise<boolean> {
        try {
            await this.reachable?.(url);
            return true;
        } catch {
            this.signals.refused();
            return false;
        }
    }
    async #connect(socket: WebSocketRoute): Promise<void> {
        const url = new URL(socket.url());
        const own = serves(this.home, url);
        if (!own) this.signals.writeBlocked('WebSocket ' + url.host);
        if (own && (await this.#allowed(new URL(url.href.replace(/^ws/u, 'http')))))
            socket.connectToServer();
        else await socket.close();
    }
}
