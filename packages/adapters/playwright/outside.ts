import { Buffer } from 'node:buffer';
import type { Request, Route } from 'playwright';
import type { Outside, Scope } from '@ade/contracts';
import { withoutTransport, type Traffic } from './traffic.js';

/**
 * Font services, site builders and public file stores. They serve the look of many sites, and
 * nobody who writes one of those sites can see who asks for the files.
 */
const listed: ReadonlySet<string> = new Set([
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'use.typekit.net',
    'cdn.jsdelivr.net',
    'cdnjs.cloudflare.com',
    'cdn.imweb.me',
    'cdn-optimized.imweb.me',
    'static.imweb.me',
    'vendor-cdn.imweb.me',
    'cdn.shopify.com',
    'static.parastorage.com',
    'static.wixstatic.com',
    'assets.squarespace.com',
    'static1.squarespace.com',
    'assets.website-files.com',
    'cdn.prod.website-files.com',
]);
const kinds: Readonly<Record<string, Outside['kind']>> = {
    stylesheet: 'style',
    font: 'font',
    image: 'image',
    script: 'script',
};
const KEPT_MS = 60 * 60_000;
const FILE_BYTES = 4_000_000;
const MOST = 40;

function fileUrl(request: Request, origin: string): URL | undefined {
    const raw = request.url();
    if (request.method() !== 'GET' || !URL.canParse(raw)) return undefined;
    const url = new URL(raw);
    const secure = url.protocol === 'https:' || url.protocol === new URL(origin).protocol;
    const web = secure && ['https:', 'http:'].includes(url.protocol);
    return web && url.origin !== origin && !url.username && !url.password ? url : undefined;
}

/**
 * Decides by fixed rules which files of other hosts a page may use. Nothing else is read. Scripts
 * load only from hosts that the user named, and every request they make is judged like any other.
 */
export class OutsideFiles {
    readonly #seen = new Map<string, Outside>();
    constructor(
        private readonly scope: Scope,
        private readonly signedIn: boolean,
        private readonly traffic: Traffic,
        private readonly reachable?: (url: URL) => Promise<void>
    ) {}
    /** Undefined when the request is not for such a file. */
    judge(request: Request): 'load' | 'block' | undefined {
        const kind = kinds[request.resourceType()];
        const url = kind && fileUrl(request, this.scope.origin);
        if (!kind || !url) return undefined;
        const { host } = url;
        const { designHosts = [], scriptHosts = [] } = this.scope;
        // What a person sees after signing in stays between them and the service.
        const design = designHosts.includes(host) || (!this.signedIn && listed.has(host));
        const loaded = scriptHosts.includes(host) || (kind !== 'script' && design);
        const key = kind + ' ' + host;
        if (this.#seen.has(key) || this.#seen.size < MOST)
            this.#seen.set(key, { host: host.slice(0, 255), kind, loaded });
        return loaded ? 'load' : 'block';
    }
    /** Sends neither cookies nor the address of the page that asked. */
    async load(route: Route): Promise<void> {
        const request = route.request();
        const kept = this.traffic.reuse(request);
        if (kept) return route.fulfill(kept);
        const url = new URL(request.url());
        await this.reachable?.(url);
        const { accept = '*/*', 'user-agent': agent = '' } = request.headers();
        const response = await fetch(url, {
            redirect: 'error',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            headers: { accept, 'user-agent': agent },
            signal: AbortSignal.timeout(10_000),
        });
        const body = Buffer.from(await response.arrayBuffer());
        if (!response.ok || body.length > FILE_BYTES) return route.abort('blockedbyclient');
        const type = response.headers.get('content-type') ?? 'application/octet-stream';
        // Without cookies the file is public, so any page may use it. Fonts depend on this.
        const headers = withoutTransport({
            'content-type': type,
            'access-control-allow-origin': '*',
        });
        const file = { status: 200, headers, body };
        this.traffic.keep(url.href, { ...file, until: Date.now() + KEPT_MS });
        return route.fulfill(file);
    }
    seen(): readonly Outside[] {
        return [...this.#seen.values()];
    }
}
