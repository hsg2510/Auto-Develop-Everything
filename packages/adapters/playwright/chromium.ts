import { chromium } from 'playwright';
import type { Browser, BrowserContext } from 'playwright';
import type { Scope } from '@ade/contracts';
import { NetworkGuard, type AddressCheck } from './network.js';
import { Album } from './album.js';
import { Traffic } from './traffic.js';
import { LiveBook } from './live.js';
import { monitorScript } from './monitor.js';
import { readerScript } from './reader.js';
import { shrink, type Size } from './shot.js';
import type { StoredState } from './vault.js';

// The caller owns interruption. Otherwise Playwright would exit before the run is saved.
const signals = { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false };
// The guard fetches every permitted request itself, so the browser needs no way out of its own.
// Shared workers and other targets that no route handler sees end at a proxy that does not exist.
// The `proxy` option would not do: the guard's own requests would inherit it.
const args = [
    '--proxy-server=http://127.0.0.1:9',
    '--proxy-bypass-list=<-loopback>',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
];
export type Launch = () => Promise<Browser>;
export const launchHeadless: Launch = () => chromium.launch({ headless: true, args, ...signals });
/** No debugging port is ever opened: control stays in the process pipe. */
export const launchHeaded: Launch = () => chromium.launch({ headless: false, args, ...signals });

/**
 * Closes a browser and returns as soon as it is gone. On a busy computer its process may take many
 * seconds more to end, which nobody has to wait for. Playwright ends it with this process at last.
 */
export async function quit(browser: Browser): Promise<void> {
    const gone = new Promise<void>((resolve) => {
        if (!browser.isConnected()) resolve();
        browser.once('disconnected', () => {
            resolve();
        });
    });
    await Promise.race([browser.close(), gone]);
}

export interface GuardedContext {
    readonly context: BrowserContext;
    readonly network: NetworkGuard;
}
export interface ContextOptions {
    readonly state?: StoredState;
    readonly headed?: boolean;
    readonly traffic?: Traffic;
}
export async function guarded(
    browser: Browser,
    scope: Scope,
    { state, headed, traffic }: ContextOptions = {},
    reachable?: AddressCheck
): Promise<GuardedContext> {
    const context = await browser.newContext({
        serviceWorkers: 'block',
        acceptDownloads: false,
        ...(state === undefined ? {} : { storageState: state }),
        ...(headed === true ? { viewport: null } : {}),
    });
    try {
        const network = new NetworkGuard(scope, {
            signedIn: state !== undefined,
            ...(reachable === undefined ? {} : { reachable }),
            ...(traffic === undefined ? {} : { traffic }),
        });
        await network.install(context);
        await context.addInitScript({ content: monitorScript + readerScript });
        context.setDefaultTimeout(2000);
        return { context, network };
    } catch (error) {
        await context.close();
        throw error;
    }
}

/** What the browsers of a run have learned about one service. */
export interface ServiceMemory {
    readonly book: LiveBook;
    readonly album: Album;
    readonly traffic: Traffic;
}

/** One lazily started Chromium process shared by isolated contexts. */
export class ChromiumProcess {
    #browser: Promise<Browser> | undefined;
    #closed = false;
    // Nothing learned about one service is used for another.
    readonly #memories = new Map<string, ServiceMemory>();
    constructor(private readonly reachable?: AddressCheck) {}

    async context(scope: Scope, options?: ContextOptions): Promise<GuardedContext> {
        const browser = await this.#running();
        const { traffic } = this.memoryOf(scope);
        return guarded(browser, scope, { ...options, traffic }, this.reachable);
    }

    async shrink(data: Uint8Array, size: Size): Promise<Uint8Array> {
        return shrink(await this.#running(), data, size);
    }

    memoryOf({ serviceId }: Scope): ServiceMemory {
        const memory = this.#memories.get(serviceId) ?? {
            book: new LiveBook(),
            album: new Album(),
            traffic: new Traffic(),
        };
        this.#memories.set(serviceId, memory);
        return memory;
    }

    async close(): Promise<void> {
        this.#closed = true;
        const browser = await this.#browser?.catch(() => null);
        this.#browser = undefined;
        if (browser) await quit(browser);
    }

    async #running(): Promise<Browser> {
        if (this.#closed) throw new Error('browser-closed');
        const current = this.#browser;
        if (current) {
            const browser = await current;
            if (browser.isConnected()) return browser;
            // Another caller may have restarted the crashed process in the meantime.
            if (this.#browser === current) this.#browser = undefined;
            return this.#running();
        }
        const starting = launchHeadless();
        this.#browser = starting;
        try {
            return await starting;
        } catch {
            if (this.#browser === starting) this.#browser = undefined;
            throw new Error('browser-unavailable');
        }
    }
}
