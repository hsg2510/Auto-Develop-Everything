import type { BrowserContext, Route, Response } from 'playwright';
import type { Scope, Effect, Observation } from '@ade/contracts';
import { safeUrl, within } from './privacy.js';

const writeMethods: Readonly<Record<string, readonly string[]>> = {
    create: ['POST'],
    update: ['PATCH', 'PUT', 'POST'],
    delete: ['DELETE'],
};
const unsafe =
    /(?:^|[^a-z])(log[-_]?out|sign[-_]?(?:out|in)|oauth|auth|login|unsubscribe|remove|delete|create|send|invite|update|write|reset|checkout|pay|payment|confirm|purchase|transfer|revoke|token|password)(?:$|[^a-z])|결제|탈퇴|제거|삭제|로그인|전송|구매/i;
export function safeRead(url: string): boolean {
    try {
        const { pathname, search } = new URL(url);
        return !unsafe.test(decodeURIComponent(pathname + search));
    } catch {
        return false;
    }
}

export class NetworkGuard {
    #permit: Effect | undefined;
    #redirects = 0;
    readonly #log: Observation['network'][number][] = [];
    #blocked = false;
    #pending = 0;
    constructor(private readonly scope: Scope) {}
    async install(context: BrowserContext): Promise<void> {
        await context.route('**/*', (route) => this.#handle(route));
        await context.routeWebSocket(/.*/, (socket) => socket.close());
        context.on('response', (response) => {
            this.#record(response);
        });
    }
    get busy(): boolean {
        return this.#pending > 0;
    }
    begin(effect: Effect): void {
        const { environment, isolated, allow } = this.scope;
        if (environment === 'sandbox' && isolated && allow.includes(effect)) this.#permit = effect;
        this.#blocked = false;
        this.#redirects = 0;
    }
    finish(): boolean {
        this.#permit = undefined;
        return this.#blocked;
    }
    take(): Observation['network'] {
        return this.#log.splice(0);
    }
    #allowed(url: string, method: string): boolean {
        if (!within(url, this.scope.origin)) return false;
        if (method === 'GET' || method === 'HEAD') return safeRead(url);
        if (!this.#permit || writeMethods[this.#permit]?.includes(method) !== true) return false;
        this.#permit = undefined;
        return true;
    }
    #record(response: Response): void {
        const url = safeUrl(response.url());
        if (!within(url, this.scope.origin) || this.#log.length >= 50) return;
        const path = new URL(url).pathname.replaceAll(/\/\d+(?=\/|$)/g, '/:id');
        this.#log.push({
            method: response.request().method(),
            path: path.slice(0, 255),
            status: response.status(),
        });
    }
    async #deny(route: Route): Promise<void> {
        const request = route.request();
        if (request.isNavigationRequest() || request.method() !== 'GET') this.#blocked = true;
        await route.abort('blockedbyclient');
    }
    // Playwright does not invoke route handlers for subsequent HTTP redirect hops.
    // Re-enter interception for every approved navigation. Never repeat a write.
    async #redirect(route: Route, location: string): Promise<void> {
        const request = route.request();
        const url = new URL(location, request.url()).href;
        if (
            !request.isNavigationRequest() ||
            request.method() !== 'GET' ||
            !this.#allowed(url, 'GET') ||
            ++this.#redirects > 6
        )
            return this.#deny(route);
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
    async #handle(route: Route): Promise<void> {
        const request = route.request();
        this.#pending++;
        try {
            if (!this.#allowed(request.url(), request.method())) {
                await this.#deny(route);
                return;
            }
            const response = await route.fetch({ maxRedirects: 0, timeout: 10_000 });
            try {
                const location = response.headers()['location'];
                await (location !== undefined && response.status() >= 300 && response.status() < 400
                    ? this.#redirect(route, location)
                    : route.fulfill({ response }));
            } finally {
                await response.dispose();
            }
        } catch {
            await route.abort().catch(() => {
                /* Disposed context. */
            });
        } finally {
            this.#pending--;
        }
    }
}
