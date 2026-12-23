import type { SessionRecord, Scope } from '@ade/contracts';
import type {
    CredentialSource,
    SessionOutcome,
    SessionPort,
    SessionRef,
    SessionRequest,
} from '@ade/ports';
import { signIn, type Credentials } from './account-login.js';
import { loginPage } from './addresses.js';
import type { ChromiumProcess, ContextOptions, GuardedContext } from './chromium.js';
import type { LoginResult, LoginWindowHost } from './login-window.js';
import { within } from './privacy.js';
import { captureState, expiryOf, type SessionVault, type StoredState } from './vault.js';
import { needsComparison, verifySession, visitAsGuest, type Verdict } from './verification.js';

type NeedsUser = Extract<SessionOutcome, { status: 'needs-user' }>;
interface Checked {
    readonly verdict: Verdict;
    readonly state: StoredState;
}
export interface SessionDependencies {
    readonly process: ChromiumProcess;
    readonly vault: SessionVault;
    readonly window: LoginWindowHost;
    readonly credentials?: CredentialSource;
}
const nobody: StoredState = { cookies: [], origins: [] };
function unavailable(reason: string): SessionOutcome {
    return { status: 'unavailable', reason };
}
function needsLogin(reason: string): NeedsUser {
    return { status: 'needs-user', kind: 'LoginRequired', reason };
}
function invalid(request: SessionRequest): string | undefined {
    const { scope, login, loginUrl, protectedUrl, offeredUrl = loginUrl } = request;
    if (login.policy === 'never') return 'login-disabled';
    if (!within(loginUrl, scope.origin) || !within(offeredUrl, scope.origin))
        return 'login-outside-origin';
    if (protectedUrl === undefined) return undefined;
    // A login page cannot prove anything about the pages behind it.
    return within(protectedUrl, scope.origin) && !loginPage(protectedUrl)
        ? undefined
        : 'invalid-protected-address';
}
const lost: Readonly<Record<Exclude<Verdict['status'], 'verified' | 'unreachable'>, string>> = {
    wall: 'session-expired',
    mfa: 'session-expired',
    unproven: 'session-unconfirmed',
    'wrong-account': 'wrong-account',
};

export class BrowserSessions implements SessionPort {
    readonly #closing = new AbortController();
    // Workers share a session, so a second request waits and then finds the stored one.
    readonly #queues = new Map<string, Promise<unknown>>();
    // A refused test account is not submitted again: repeated attempts could lock it.
    readonly #refusals = new Map<string, NeedsUser>();

    constructor(private readonly deps: SessionDependencies) {}

    async ensure(request: SessionRequest, signal: AbortSignal): Promise<SessionOutcome> {
        const problem = invalid(request);
        if (problem !== undefined) return unavailable(problem);
        const id = this.deps.vault.idFor(request.scope, request.login);
        const stop = AbortSignal.any([signal, this.#closing.signal]);
        const previous = this.#queues.get(id) ?? Promise.resolve();
        const turn = previous.then(async () => {
            if (stop.aborted) return unavailable('aborted');
            // Raw errors may quote addresses or form values.
            return this.#obtain(id, request, stop).catch(() =>
                unavailable(stop.aborted ? 'aborted' : 'session-check-failed')
            );
        });
        this.#queues.set(id, turn);
        return turn;
    }

    async discard(session: SessionRef, scope: Scope): Promise<void> {
        const { vault } = this.deps;
        if ((await vault.load(session, scope)) !== undefined) await vault.remove(session.id);
    }

    async close(): Promise<void> {
        this.#closing.abort();
        await Promise.all(this.#queues.values());
    }

    async #obtain(
        id: string,
        request: SessionRequest,
        signal: AbortSignal
    ): Promise<SessionOutcome> {
        const stored = await this.#restore(id, request, signal);
        if (typeof stored !== 'string') return stored;
        const result = await this.#login(id, request, signal, stored);
        if (result.status !== 'verified') return result;
        // A login that only lives in the window, such as sessionStorage, cannot be reused.
        const { verdict, state } = await this.#check(result.state, request, signal);
        if (verdict.status !== 'verified') return unavailable('session-not-restorable');
        this.#refusals.delete(id);
        return this.#accept(request, state, result.method, verdict.signals);
    }

    /** The reason why no stored session can be used, or a final outcome. */
    async #restore(
        id: string,
        request: SessionRequest,
        signal: AbortSignal
    ): Promise<string | SessionOutcome> {
        const { vault } = this.deps;
        const stored = await vault.load({ id, role: request.login.role }, request.scope);
        if (!stored) return 'no-session';
        const { verdict, state } = await this.#check(stored, request, signal);
        if (verdict.status === 'verified')
            return this.#accept(request, state, 'saved', verdict.signals);
        if (signal.aborted) return unavailable('aborted');
        if (verdict.status === 'unreachable') return unavailable('service-unreachable');
        await vault.remove(id);
        return lost[verdict.status];
    }

    async #accept(
        { scope, login }: SessionRequest,
        state: StoredState,
        method: SessionRecord['method'],
        signals: readonly string[]
    ): Promise<SessionOutcome> {
        const id = await this.deps.vault.save(scope, login, state);
        const { role, account } = login;
        const verifiedAt = Date.now();
        const session: SessionRecord = {
            id,
            role,
            account,
            status: 'Valid',
            method,
            signals: [...signals],
            verifiedAt,
            expiresAt: expiryOf(state),
        };
        return { status: 'valid', session };
    }

    async #login(
        id: string,
        request: SessionRequest,
        signal: AbortSignal,
        reason: string
    ): Promise<LoginResult> {
        const { scope, login, attended } = request;
        const refusal = this.#refusals.get(id);
        const permitted = scope.environment === 'sandbox' && scope.isolated;
        const credentials = permitted ? this.deps.credentials?.read(scope, login) : undefined;
        if (attended) {
            const usable = refusal?.reason === 'test-account-rejected' ? undefined : credentials;
            return this.deps.window.attend(request, signal, usable);
        }
        if (refusal) return refusal;
        if (!credentials) return needsLogin(reason);
        const result = await this.#automatic(request, credentials, signal);
        if (result.status === 'needs-user') this.#refusals.set(id, result);
        return result;
    }

    async #automatic(
        request: SessionRequest,
        credentials: Credentials,
        signal: AbortSignal
    ): Promise<LoginResult> {
        const { scope, loginUrl } = request;
        return this.#isolated(scope, {}, signal, async (guarded): Promise<LoginResult> => {
            const { context, network } = guarded;
            network.switchTo('handoff');
            const page = await context.newPage();
            try {
                await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 15_000 });
            } catch {
                return { status: 'unavailable', reason: 'service-unreachable' };
            }
            const attempt = await signIn(page, network, scope.origin, credentials);
            const code = { status: 'needs-user', kind: 'MfaRequired', reason: 'mfa' } as const;
            if (attempt === 'mfa') return code;
            if (attempt === 'rejected') return needsLogin('test-account-rejected');
            if (attempt === 'no-form') return needsLogin('login-form-unsupported');
            const verdict = await verifySession(guarded, request);
            if (verdict.status === 'mfa') return code;
            if (verdict.status === 'wrong-account') return needsLogin('wrong-account');
            if (verdict.status !== 'verified') return needsLogin('login-unconfirmed');
            const state = await captureState(context, scope.origin);
            return { status: 'verified', state, method: 'test-account' };
        });
    }

    async #check(
        stored: StoredState,
        request: SessionRequest,
        signal: AbortSignal
    ): Promise<Checked> {
        const { scope } = request;
        const seen = await this.#isolated(scope, { state: stored }, signal, async (guarded) => {
            const verdict = await verifySession(guarded, request);
            // Servers may rotate a cookie on use.
            const state =
                verdict.status === 'verified'
                    ? await captureState(guarded.context, scope.origin)
                    : stored;
            return { verdict, state };
        });
        if (!needsComparison(seen.verdict)) return seen;
        // The page might lack the offer for everybody by now. All but the session stays the same.
        const guest = await this.#isolated(scope, { state: nobody }, signal, async (guarded) =>
            visitAsGuest(guarded, request)
        );
        if (guest === 'wall') return seen;
        const status = guest === 'unreachable' ? guest : 'unproven';
        return { state: stored, verdict: { status } };
    }

    async #isolated<T>(
        scope: Scope,
        options: ContextOptions,
        signal: AbortSignal,
        use: (guarded: GuardedContext) => Promise<T>
    ): Promise<T> {
        const guarded = await this.deps.process.context(scope, options);
        const stop = () => {
            guarded.context.close().catch(() => {
                /* Already closed. */
            });
        };
        signal.addEventListener('abort', stop);
        try {
            signal.throwIfAborted();
            return await use(guarded);
        } finally {
            signal.removeEventListener('abort', stop);
            await guarded.context.close();
        }
    }
}
