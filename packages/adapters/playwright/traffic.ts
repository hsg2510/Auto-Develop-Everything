import { setTimeout as delay } from 'node:timers/promises';
import type { APIResponse, Request } from 'playwright';

/** A response body that may be used again, together with the headers that describe it. */
export interface KeptFile {
    readonly status: number;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: Buffer;
}
type Kept = KeptFile & { readonly until: number };

const files: ReadonlySet<string> = new Set(['script', 'stylesheet', 'font', 'image']);
const FILE_BYTES = 4_000_000;
const TOTAL_BYTES = 64_000_000;
const REFUSED_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
// The body is kept decoded, so these no longer describe it.
const transport: ReadonlySet<string> = new Set([
    'connection',
    'content-encoding',
    'content-length',
    'transfer-encoding',
]);

export function withoutTransport(
    headers: Readonly<Record<string, string>>
): Readonly<Record<string, string>> {
    return Object.fromEntries(Object.entries(headers).filter(([name]) => !transport.has(name)));
}
/** How long everybody may use the same copy. Without a word of the service browsers guess. */
function lifetime(headers: Readonly<Record<string, string>>): number {
    const { 'cache-control': rule = '', vary = '', 'set-cookie': cookie, expires } = headers;
    if (cookie !== undefined || /no-store|no-cache|private/i.test(rule)) return 0;
    if (/\*|cookie|authorization/i.test(vary)) return 0;
    const stated = /(?:^|[\s,])max-age=(\d{1,9})/i.exec(rule)?.[1];
    if (stated !== undefined) return Number(stated) * 1000;
    // What has not changed for long will hardly change now. A tenth of that time is customary.
    const unchanged = Date.now() - Date.parse(headers['last-modified'] ?? '');
    return expires === undefined && unchanged > 0 ? Math.min(unchanged / 10, DAY_MS) : 0;
}
function refuses(response: APIResponse): boolean {
    const status = response.status();
    return status === 429 || (status === 503 && response.headers()['retry-after'] !== undefined);
}

/**
 * What all browsers of one service share on the way to it. Intercepting requests turns the
 * browser's own cache off, so unchanged files would otherwise be fetched again for every page.
 */
export class Traffic {
    readonly #kept = new Map<string, Kept>();
    #bytes = 0;
    #nextAt = 0;
    #refusedUntil = 0;

    /** The service asked for fewer requests. Nothing more is sent to it for a while. */
    get refused(): boolean {
        return Date.now() < this.#refusedUntil;
    }
    /** Waits until the next page may be opened. Callers get their turns in order. */
    async turn(paceMs: number | undefined): Promise<void> {
        if (paceMs === undefined || paceMs === 0) return;
        const now = Date.now();
        const at = Math.max(now, this.#nextAt);
        this.#nextAt = at + paceMs;
        if (at > now) await delay(at - now);
    }
    reuse(request: Request): KeptFile | undefined {
        const url = request.url();
        const file = request.method() === 'GET' ? this.#kept.get(url) : undefined;
        if (file === undefined || Date.now() < file.until) return file;
        this.#bytes -= file.body.length;
        this.#kept.delete(url);
        return undefined;
    }
    async learn(request: Request, response: APIResponse): Promise<void> {
        if (refuses(response)) {
            const seconds = Number(response.headers()['retry-after'] ?? 0);
            const wait = Number.isFinite(seconds) ? seconds * 1000 : 0;
            this.#refusedUntil = Date.now() + Math.max(REFUSED_MS, wait);
            return;
        }
        if (response.status() !== 200 || request.method() !== 'GET') return;
        const headers = response.headers();
        const life = files.has(request.resourceType()) ? lifetime(headers) : 0;
        if (life > 0)
            this.keep(request.url(), {
                status: 200,
                headers: withoutTransport(headers),
                body: await response.body(),
                until: Date.now() + life,
            });
    }
    keep(url: string, file: Kept): void {
        const size = file.body.length;
        if (this.#kept.has(url) || size > FILE_BYTES || this.#bytes + size > TOTAL_BYTES) return;
        this.#kept.set(url, file);
        this.#bytes += size;
    }
}
