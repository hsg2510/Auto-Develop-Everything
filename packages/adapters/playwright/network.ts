import type { APIResponse, BrowserContext, Page, Request, Response, Route } from 'playwright';
import {
    changeable,
    type Scope,
    type Effect,
    type Observation,
    type Outside,
} from '@ade/contracts';
import { accountAddress, loginPage, pageFile, paymentAddress, safeRead } from './addresses.js';
import { OutsideFiles } from './outside.js';
import { safeUrl, signInAddress, within } from './privacy.js';
import { excerpt } from './stream.js';
import { Traffic } from './traffic.js';

const writeMethods: Readonly<Record<string, readonly string[]>> = {
    create: ['POST'],
    update: ['PATCH', 'PUT', 'POST'],
    delete: ['DELETE'],
};
// Real services seldom follow the conventions above, and one step may need several requests.
const sent = ['POST', 'PUT', 'PATCH'];
const liveMethods: Readonly<Record<string, readonly string[]>> = {
    create: sent,
    update: sent,
    delete: ['DELETE', 'POST'],
};
const LIVE_WRITES = 5;
const maxHops = 6;
// A login provider may take more steps, and its page may wait for an answer on the phone.
const attendedHops = 20;
const attendedMs = 60_000;
/**
 * `explore` allows reads and single approved writes. `handoff` lets a test account sign in: every
 * same-origin request passes. `attended` is for a person at the login window, whom the service may
 * also send to a login provider. Nothing is recorded in the last two.
 */
export type GuardMode = 'explore' | 'handoff' | 'attended';
/** Rejects when the name of an address now leads to a private network. */
export type AddressCheck = (url: URL) => Promise<void>;

function redirection(response: APIResponse): string | undefined {
    const status = response.status();
    return status >= 300 && status < 400 ? response.headers()['location'] : undefined;
}
function mainPage(response: Response): Page | undefined {
    try {
        const frame = response.frame();
        return frame.parentFrame() === null ? frame.page() : undefined;
    } catch {
        return undefined;
    }
}

/** Whether the request would replace the page itself, not a frame within it. */
function replaces(request: Request): boolean {
    if (!request.isNavigationRequest()) return false;
    try {
        return request.frame().parentFrame() === null;
    } catch {
        // The page of a new window is not there yet.
        return true;
    }
}

export interface GuardOptions {
    readonly signedIn?: boolean;
    readonly reachable?: AddressCheck;
    readonly traffic?: Traffic;
}
/** What was refused during one action. A refused way to another page outweighs any other request. */
export type Refusal = 'navigation' | 'request';
/** What one action may do besides reading. */
export interface Grant {
    readonly writes?: boolean;
    readonly payment?: boolean;
}

export class NetworkGuard {
    #mode: GuardMode = 'explore';
    #permit: Effect | undefined;
    #left = 0;
    #payment = false;
    // The control has led to another document, which now makes requests of its own.
    #arrived = false;
    #effect: Effect | undefined;
    #wall: string | undefined;
    #next: string | undefined;
    #redirects = 0;
    readonly #log: Observation['network'][number][] = [];
    readonly #statuses = new WeakMap<Page, number>();
    #blocked: Refusal | undefined;
    #pending = 0;
    readonly #closed = new AbortController();
    readonly #excerpts = new Map<string, number>();
    readonly #live: boolean;
    readonly #traffic: Traffic;
    readonly #files: OutsideFiles;
    readonly #reach: AddressCheck | undefined;
    constructor(
        private readonly scope: Scope,
        { signedIn = false, reachable, traffic = new Traffic() }: GuardOptions = {}
    ) {
        this.#live = scope.liveChanges === true;
        this.#traffic = traffic;
        this.#reach = reachable;
        this.#files = new OutsideFiles(scope, signedIn, traffic, reachable);
    }
    async install(context: BrowserContext): Promise<void> {
        await context.route('**/*', (route) => this.#handle(route));
        await context.routeWebSocket(/.*/, (socket) => socket.close());
        context.on('response', (response) => {
            this.#record(response);
        });
        context.on('close', () => {
            this.#closed.abort();
        });
    }
    /** The service answered that it gets too many requests. */
    get refused(): boolean {
        return this.#mode === 'explore' && this.#traffic.refused;
    }
    get busy(): boolean {
        return this.#pending > 0;
    }
    // Switching keeps the installed handlers. Reinstalling them would accumulate listeners.
    switchTo(mode: GuardMode): void {
        this.#mode = mode;
        this.#permit = undefined;
        this.#effect = undefined;
        this.#wall = undefined;
        this.#redirects = 0;
        this.#log.length = 0;
    }
    /** Status of the document in the main frame. */
    status(page: Page): number | undefined {
        return this.#statuses.get(page);
    }
    begin(effect: Effect, { writes = true, payment = false }: Grant = {}): void {
        const granted = changeable(this.scope) && this.scope.allow.includes(effect);
        this.#permit = granted && writes ? effect : undefined;
        this.#left = this.#live ? LIVE_WRITES : 1;
        this.#payment = payment;
        this.#arrived = false;
        this.#effect = effect;
        this.#blocked = undefined;
        this.#redirects = 0;
    }
    finish(): Refusal | undefined {
        this.#permit = undefined;
        this.#effect = undefined;
        this.#payment = false;
        return this.#blocked;
    }
    /** Files of other hosts that the pages of this context asked for. */
    outside(): readonly Outside[] {
        return this.#files.seen();
    }
    take(): Observation['network'] {
        return this.#log.splice(0);
    }
    #allowed(request: Request): boolean {
        const url = request.url();
        const method = request.method();
        if (this.#mode !== 'explore') return this.#reachable(url);
        if (!within(url, this.scope.origin)) return false;
        if (method === 'GET' || method === 'HEAD') return this.#reads(request);
        if (!this.#permit || accountAddress(url)) return false;
        if (this.#live && !this.#payment && paymentAddress(url)) return false;
        const methods = this.#live ? liveMethods : writeMethods;
        if (methods[this.#permit]?.includes(method) !== true) return false;
        this.#left--;
        if (this.#left === 0) this.#permit = undefined;
        return true;
    }
    #reads(request: Request): boolean {
        const url = request.url();
        const file = request.method() === 'GET' && pageFile(url, request.resourceType());
        return file || this.#readable(url) || this.#atWall(request);
    }
    #readable(url: string): boolean {
        return safeRead(url, this.#live) || (this.#payment && paymentAddress(url));
    }
    // Reading may end at a login form, through a redirect or the page's own navigation.
    #atWall(request: Request): boolean {
        const url = request.url();
        if (request.method() !== 'GET' || !request.isNavigationRequest() || !loginPage(url))
            return false;
        const redirected = url.split('#')[0] === this.#wall;
        this.#wall = undefined;
        return redirected || this.#effect === undefined || this.#effect === 'read';
    }
    #record(response: Response): void {
        const request = response.request();
        if (request.isNavigationRequest()) {
            const page = mainPage(response);
            if (page) {
                this.#statuses.set(page, response.status());
                this.#arrived = true;
                // Whatever the next page sends on its own was not asked for by the control.
                if (this.#live) this.#permit = undefined;
            }
        }
        const url = safeUrl(response.url());
        if ((this.#excerpts.get(request.url()) ?? 0) > 1) return;
        if (this.#mode !== 'explore' || !within(url, this.scope.origin) || this.#log.length >= 50)
            return;
        const path = new URL(url).pathname.replaceAll(/\/\d+(?=\/|$)/g, '/:id');
        this.#log.push({
            method: request.method(),
            path: path.slice(0, 255),
            status: response.status(),
        });
    }
    async #deny(route: Route): Promise<void> {
        const request = route.request();
        // A signal in the background says nothing about what the control does.
        const foreign = this.#live && !within(request.url(), this.scope.origin);
        const aside = request.resourceType() === 'ping' || foreign || this.#arrived;
        if (replaces(request)) this.#blocked = 'navigation';
        else if (request.isNavigationRequest() || (request.method() !== 'GET' && !aside))
            this.#blocked ??= 'request';
        await route.abort('blockedbyclient');
    }
    #reachable(url: string): boolean {
        if (this.#mode === 'attended') return signInAddress(url, this.scope.origin);
        if (!within(url, this.scope.origin)) return false;
        return this.#mode === 'handoff' || this.#readable(url) || loginPage(url);
    }
    // Playwright does not invoke route handlers for subsequent HTTP redirect hops.
    // Re-enter interception for every approved navigation. Never repeat a write: after a
    // submitted form the browser itself continues with a plain GET.
    async #redirect(route: Route, status: number, location: string): Promise<void> {
        const request = route.request();
        const url = new URL(location, request.url()).href;
        const method = request.method();
        const reading = method === 'GET' || (method === 'POST' && status <= 303);
        const most = this.#mode === 'attended' ? attendedHops : maxHops;
        if (!reading || !this.#reachable(url) || ++this.#redirects > most) return this.#deny(route);
        if (!request.isNavigationRequest())
            return this.#mode === 'explore' ? this.#deny(route) : this.#follow(route, url);
        this.#next = url.split('#')[0];
        if (this.#mode === 'explore' && !this.#readable(url)) this.#wall = this.#next;
        const escaped = url
            .replaceAll('&', '&amp;')
            .replaceAll('"', '&quot;')
            .replaceAll('<', '&lt;');
        await route.fulfill({
            status: 200,
            contentType: 'text/html',
            body: '<meta http-equiv="refresh" content="0; URL=' + escaped + '">',
        });
    }
    // A scripted login request may answer with redirects. Each hop is judged like the first one.
    async #follow(route: Route, start: string): Promise<void> {
        const { authorization, ...headers } = route.request().headers();
        const { origin } = new URL(route.request().url());
        let url = start;
        for (let hop = 0; hop < maxHops && this.#reachable(url); hop++) {
            await this.#reach?.(new URL(url));
            // As in any browser, a token for one host is not passed on to another.
            const own = authorization !== undefined && new URL(url).origin === origin;
            const response = await route.fetch({
                url,
                method: 'GET',
                headers: own ? { ...headers, authorization } : headers,
                maxRedirects: 0,
                timeout: 10_000,
            });
            const location = redirection(response);
            if (location === undefined) return route.fulfill({ response });
            url = new URL(location, url).href;
        }
        await this.#deny(route);
    }
    async #handle(route: Route): Promise<void> {
        const request = route.request();
        // A person may follow any number of links, so only one chain is bounded here.
        if (this.#mode !== 'explore' && request.url() !== this.#next) this.#redirects = 0;
        // An open stream is no sign of loading.
        const endless = request.resourceType() === 'eventsource';
        if (!endless) this.#pending++;
        try {
            const file = this.#mode === 'explore' && this.#files.judge(request) === 'load';
            if (file && !this.refused) {
                await this.#files.load(route);
                return;
            }
            if (this.refused || !this.#allowed(request)) {
                await this.#deny(route);
                return;
            }
            // A name can point somewhere else than it did when the run was started.
            await this.#reach?.(new URL(request.url()));
            await (endless ? this.#stream(route) : this.#answer(route));
        } catch {
            await route.abort().catch(() => {
                /* Disposed context. */
            });
        } finally {
            if (!endless) this.#pending--;
        }
    }
    async #answer(route: Route): Promise<void> {
        const request = route.request();
        const kept = this.#traffic.reuse(request);
        if (kept) return route.fulfill(kept);
        const timeout = this.#mode === 'attended' ? attendedMs : 10_000;
        const response = await route.fetch({ maxRedirects: 0, timeout });
        try {
            await this.#traffic.learn(request, response);
            const location = redirection(response);
            await (location === undefined
                ? route.fulfill({ response })
                : this.#redirect(route, response.status(), location));
        } finally {
            await response.dispose();
        }
    }
    async #stream(route: Route): Promise<void> {
        const request = route.request();
        const count = (this.#excerpts.get(request.url()) ?? 0) + 1;
        this.#excerpts.set(request.url(), count);
        // Often enough to be recognized at first, then rarely to spare the service.
        const body = await excerpt(request, count < 5 ? 400 : 8000, this.#closed.signal);
        await (body === undefined
            ? route.abort()
            : route.fulfill({ contentType: 'text/event-stream', body }));
    }
}
