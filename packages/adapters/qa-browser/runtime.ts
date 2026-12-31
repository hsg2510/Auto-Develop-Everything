import { chromium, type Browser } from 'playwright';
import type { InspectingBrowserPort, QaAccounts } from '@ade/ports';
import { QaBrowser } from './browser.js';

export interface QaBrowserOptions {
    readonly accounts: QaAccounts;
    /** Asked before every request. Rejects when the address leads to a private network. */
    readonly reachable?: (url: URL) => Promise<void>;
}

/** Shares one Chromium process between isolated visits. It starts with the first of them. */
export class QaBrowserRuntime {
    #browser: Promise<Browser> | undefined;
    #closed = false;
    constructor(private readonly options: QaBrowserOptions) {}

    browser(): InspectingBrowserPort {
        const { accounts, reachable } = this.options;
        return new QaBrowser({ accounts, reachable, running: () => this.#running() });
    }
    async close(): Promise<void> {
        this.#closed = true;
        const browser = await this.#browser?.catch(() => null);
        this.#browser = undefined;
        if (!browser) return;
        // The process may take many seconds more to end on a busy computer. Nobody waits for that.
        const gone = new Promise<void>((resolve) => {
            if (!browser.isConnected()) resolve();
            browser.once('disconnected', () => {
                resolve();
            });
        });
        await Promise.race([browser.close(), gone]);
    }

    async #running(): Promise<Browser> {
        if (this.#closed) throw new Error('browser-closed');
        const current = this.#browser;
        if (!current) return this.#launch();
        const browser = await current;
        if (browser.isConnected()) return browser;
        // Another visit may have restarted the crashed process in the meantime.
        if (this.#browser === current) this.#browser = undefined;
        return this.#running();
    }
    async #launch(): Promise<Browser> {
        const starting = chromium.launch({
            headless: true,
            // The caller owns interruption, so that it can still save what it has found.
            handleSIGINT: false,
            handleSIGTERM: false,
            handleSIGHUP: false,
        });
        this.#browser = starting;
        try {
            return await starting;
        } catch (error) {
            if (this.#browser === starting) this.#browser = undefined;
            throw error;
        }
    }
}
