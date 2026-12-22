import type { BrowserPort, CredentialSource, LoginAssistPort, SessionPort } from '@ade/ports';
import { PlaywrightAdapter } from './adapter.js';
import { ChromiumProcess, launchHeaded, type Launch } from './chromium.js';
import type { AddressCheck } from './network.js';
import { desktopLockFile } from './desktop-lock.js';
import { LoginWindowHost } from './login-window.js';
import { BrowserSessions } from './sessions.js';
import { SessionVault } from './vault.js';

export interface PlaywrightRuntimeOptions {
    /** Data directory. Sessions are kept in its private `sessions` folder. */
    readonly root: string;
    readonly assistants?: readonly LoginAssistPort[];
    /** Test accounts, consulted only for an isolated sandbox. */
    readonly credentials?: CredentialSource;
    readonly loginTimeoutMs?: number;
    /** Test seam for driving the window from outside. No command or request may set it. */
    readonly launchWindow?: Launch;
    readonly lockFile?: string;
    /** Asked again before every request, not only when a run starts. */
    readonly reachable?: AddressCheck;
}

/** Shares one Chromium process between isolated browser contexts and owns their sessions. */
export class PlaywrightRuntime {
    readonly sessions: SessionPort;
    readonly #process: ChromiumProcess;
    readonly #vault: SessionVault;
    readonly #sessions: BrowserSessions;

    constructor(options: PlaywrightRuntimeOptions) {
        const { reachable } = options;
        this.#process = new ChromiumProcess(reachable);
        this.#vault = new SessionVault(options.root);
        const window = new LoginWindowHost({
            launch: options.launchWindow ?? launchHeaded,
            assistants: options.assistants ?? [],
            timeoutMs: options.loginTimeoutMs ?? 5 * 60_000,
            lockFile: options.lockFile ?? desktopLockFile,
            ...(reachable === undefined ? {} : { reachable }),
        });
        this.#sessions = new BrowserSessions({
            process: this.#process,
            vault: this.#vault,
            window,
            ...(options.credentials === undefined ? {} : { credentials: options.credentials }),
        });
        this.sessions = this.#sessions;
    }

    browser(): BrowserPort {
        return new PlaywrightAdapter({ process: this.#process, vault: this.#vault });
    }

    async close(): Promise<void> {
        await this.#sessions.close();
        await this.#process.close();
    }
}
