import { randomInt } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Browser, Page } from 'playwright';
import type { InterventionKind, SessionRecord } from '@ade/contracts';
import type { LoginAssistPort, SessionRequest } from '@ade/ports';
import { signIn, type Credentials } from './account-login.js';
import { guarded, type GuardedContext, type Launch } from './chromium.js';
import { lockDesktop } from './desktop-lock.js';
import type { AddressCheck } from './network.js';
import { accessTo } from './observation.js';
import { within } from './privacy.js';
import { captureState, type StoredState } from './vault.js';
import { verifySession } from './verification.js';

const pollMs = 250;
const assistMs = 60_000;
// Launch, a last verification and shutdown happen outside the time given to the user.
const lockMarginMs = 120_000;

export type LoginResult =
    | {
          readonly status: 'verified';
          readonly state: StoredState;
          readonly method: SessionRecord['method'];
      }
    | {
          readonly status: 'needs-user';
          readonly kind: Extract<InterventionKind, 'LoginRequired' | 'MfaRequired'>;
          readonly reason: string;
      }
    | { readonly status: 'unavailable'; readonly reason: string };
export interface WindowOptions {
    readonly launch: Launch;
    readonly assistants: readonly LoginAssistPort[];
    readonly timeoutMs: number;
    readonly lockFile: string;
    readonly reachable?: AddressCheck;
}

// Serialized by Playwright. Keep it free of host captures.
function markTitle(marker: string) {
    if (globalThis.top !== globalThis.self) return;
    const apply = () => {
        if (!document.title.startsWith(marker)) document.title = marker + ' ' + document.title;
    };
    document.addEventListener('DOMContentLoaded', () => {
        apply();
        new MutationObserver(apply).observe(document.head, {
            subtree: true,
            childList: true,
            characterData: true,
        });
    });
}
function windowTitle(): string {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 6 }, () => letters[randomInt(letters.length)]).join('');
    return `[ADE-${code}]`;
}

function ignore(): void {
    /* Closed meanwhile; the wait reports it. */
}

/** Follows one open window until the login is proven or can no longer succeed. */
class Handover {
    readonly #deadline: number;
    readonly #gone = new AbortController();
    #kind: 'LoginRequired' | 'MfaRequired' = 'LoginRequired';

    constructor(
        private readonly browser: Browser,
        private readonly window: GuardedContext,
        private readonly request: SessionRequest,
        private readonly signal: AbortSignal,
        timeoutMs: number
    ) {
        this.#deadline = Date.now() + timeoutMs;
        browser.on('disconnected', () => {
            this.#gone.abort();
        });
        window.context.on('page', (page) => {
            page.on('close', () => {
                if (window.context.pages().length === 0) this.#gone.abort();
            });
        });
    }

    // The answer is not evidence. It only shows that the hand-over has ended.
    async assist(assistants: readonly LoginAssistPort[], title: string): Promise<boolean> {
        const time = Math.max(1, Math.min(assistMs, this.#deadline - Date.now()));
        const signal = AbortSignal.any([this.signal, this.#gone.signal, AbortSignal.timeout(time)]);
        const interrupted = new Promise<'failed'>((resolve) => {
            signal.addEventListener('abort', () => {
                resolve('failed');
            });
        });
        const { origin } = this.request.scope;
        const window = { title, origin, purpose: 'The user signs in to the service in person.' };
        try {
            for (const assistant of assistants) {
                if (
                    !(await Promise.race([
                        assistant.available(signal),
                        interrupted.then(() => false),
                    ]))
                )
                    continue;
                const answer = await Promise.race([assistant.assist(window, signal), interrupted]);
                return answer === 'returned';
            }
        } catch {
            // A broken assistant never blocks the user.
        }
        return false;
    }

    /** The assistant may look at the screen, so an empty page hides the login until it is done. */
    async covered(
        login: Page,
        title: string,
        assistants: readonly LoginAssistPort[]
    ): Promise<boolean> {
        if (assistants.length === 0) {
            await login.bringToFront().catch(ignore);
            return false;
        }
        const cover = await this.window.context.newPage();
        const uncover = () => {
            cover.close().catch(ignore);
        };
        login.once('close', uncover);
        try {
            await cover.setContent(`<title>${title}</title><p>로그인 창을 준비하고 있습니다.</p>`);
            await cover.bringToFront();
            return await this.assist(assistants, title);
        } catch {
            return false;
        } finally {
            login.off('close', uncover);
            await cover.close().catch(ignore);
            await login.bringToFront().catch(ignore);
        }
    }

    async wait(method: SessionRecord['method']): Promise<LoginResult> {
        let next = 0;
        for (;;) {
            const reason = this.#ended();
            if (reason === 'aborted') return { status: 'unavailable', reason };
            if (reason !== undefined) return { status: 'needs-user', kind: this.#kind, reason };
            if (Date.now() >= next && (await this.#ready())) {
                const outcome = await this.#verify(method).catch(() => null);
                if (outcome) return outcome;
                // Every check opens a tab in front of the user.
                next = Date.now() + 1500;
            }
            await delay(pollMs);
        }
    }

    #ended(): string | undefined {
        if (this.signal.aborted) return 'aborted';
        if (!this.browser.isConnected()) return 'browser-closed';
        if (this.window.context.pages().every((page) => page.isClosed())) return 'window-closed';
        return Date.now() >= this.#deadline ? 'login-timeout' : undefined;
    }

    async #ready(): Promise<boolean> {
        const { origin } = this.request.scope;
        const { context, network } = this.window;
        for (const page of context.pages()) {
            if (!within(page.url(), origin)) continue;
            const target = { origin, status: network.status(page) };
            const access = await accessTo(page, target).catch(() => null);
            if (access?.kind === 'mfa-required') this.#kind = 'MfaRequired';
            else if (access?.kind === 'login-required') this.#kind = 'LoginRequired';
            else if (access !== null && access?.kind !== 'anonymous') return true;
        }
        return false;
    }

    async #verify(method: SessionRecord['method']): Promise<LoginResult | undefined> {
        const verdict = await verifySession(this.window, this.request);
        if (verdict.status === 'wrong-account')
            return { status: 'needs-user', kind: 'LoginRequired', reason: 'wrong-account' };
        if (verdict.status !== 'verified') return undefined;
        const state = await captureState(this.window.context, this.request.scope.origin);
        return { status: 'verified', state, method };
    }
}

/**
 * A dedicated visible browser in which the user signs in. Exploration never runs in it, and
 * nothing it shows is recorded.
 */
export class LoginWindowHost {
    constructor(private readonly options: WindowOptions) {}

    async attend(
        request: SessionRequest,
        signal: AbortSignal,
        credentials?: Credentials
    ): Promise<LoginResult> {
        const { lockFile, launch, timeoutMs } = this.options;
        const release = await lockDesktop(lockFile, timeoutMs + lockMarginMs);
        if (!release) return { status: 'unavailable', reason: 'desktop-busy' };
        try {
            const browser = await launch().catch(() => null);
            if (!browser) return { status: 'unavailable', reason: 'window-unavailable' };
            const quit = () => {
                browser.close().catch(() => {
                    /* The user already quit it. */
                });
            };
            signal.addEventListener('abort', quit);
            try {
                const result = await this.#handOver(browser, request, signal, credentials);
                return signal.aborted ? { status: 'unavailable', reason: 'aborted' } : result;
            } finally {
                signal.removeEventListener('abort', quit);
                await browser.close().catch(() => {
                    /* The user already quit it. */
                });
            }
        } finally {
            await release();
        }
    }

    async #handOver(
        browser: Browser,
        request: SessionRequest,
        signal: AbortSignal,
        credentials: Credentials | undefined
    ): Promise<LoginResult> {
        const { scope, loginUrl } = request;
        const { assistants, timeoutMs, reachable } = this.options;
        const window = await guarded(browser, scope, { headed: true }, reachable);
        // A test account is typed in only where nothing can leave the service.
        window.network.switchTo(credentials ? 'handoff' : 'attended');
        const title = windowTitle();
        await window.context.addInitScript(markTitle, title);
        const handover = new Handover(browser, window, request, signal, timeoutMs);
        const page = await window.context.newPage();
        try {
            await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 15_000 });
        } catch {
            const reason = page.isClosed() ? 'window-closed' : 'service-unreachable';
            return page.isClosed()
                ? { status: 'needs-user', kind: 'LoginRequired', reason }
                : { status: 'unavailable', reason };
        }
        const attempt =
            credentials && (await signIn(page, window.network, scope.origin, credentials));
        if (attempt === 'accepted') return handover.wait('test-account');
        window.network.switchTo('attended');
        const assisted = await handover.covered(page, title, assistants);
        return handover.wait(assisted ? 'skydive' : 'user');
    }
}
