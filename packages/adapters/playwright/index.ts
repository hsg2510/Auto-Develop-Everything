import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import type { BrowserPort, DispatchResult, Permit } from '@ade/ports';
import { observationSchema, scopeSchema } from '@ade/contracts';
import type { ActionSpec, Observation, Scope } from '@ade/contracts';
import { NetworkGuard, safeRead } from './network.js';
import { inspect } from './observation.js';
import type { Binding } from './controls.js';
import { within, maskedScreenshot, digest } from './privacy.js';
import { settle, installObserver } from './stability.js';

interface Session {
    readonly scope: Scope;
    readonly network: NetworkGuard;
    page: Page;
    stable: boolean;
}
interface Snapshot {
    readonly revision: string;
    readonly fingerprint: string;
}
async function perform({ action, target, option }: Binding): Promise<void> {
    switch (action.kind) {
        case 'click': {
            return target.click();
        }
        case 'hover': {
            return target.hover();
        }
        case 'press': {
            if (!action.key) throw new Error('missing key');
            return target.press(action.key);
        }
        case 'fill': {
            return target.fill(action.fieldType === 'number' ? '1' : 'Sample');
        }
        case 'select': {
            if (option === undefined) throw new Error('missing option');
            await target.selectOption({ label: option });
            return;
        }
        case 'scroll': {
            await target.hover();
            await target.page().mouse.wheel(0, 480);
        }
    }
}
function allowed(session: Session, spec: ActionSpec, permit: Permit): boolean {
    const { scope, stable } = session;
    if (
        !stable ||
        spec.disabled ||
        spec.ambiguous ||
        spec.sensitive ||
        permit.effect === 'external'
    )
        return false;
    if (spec.href !== undefined && !within(spec.href, scope.origin)) return false;
    if (!scope.allow.includes(permit.effect)) return false;
    if (scope.environment === 'sandbox' && scope.isolated) return true;
    if (spec.submit === true || spec.kind === 'fill' || spec.kind === 'select') return false;
    return permit.effect === 'read' || permit.effect === 'ui';
}
async function current(
    session: Session,
    stored: Snapshot,
    spec: ActionSpec
): Promise<Binding | undefined> {
    const now = await inspect(session.page);
    const binding = now.bindings.get(spec.id);
    if (stored.fingerprint !== digest(now.data) || !isDeepStrictEqual(binding?.action, spec))
        return;
    return binding;
}
async function deliver(
    session: Session,
    binding: Binding,
    effect: Permit['effect']
): Promise<DispatchResult> {
    session.network.begin(effect);
    try {
        await perform(binding);
        session.stable = await settle(session.page, session.network);
    } catch {
        session.network.finish();
        return { status: 'unknown', reason: 'dispatch-interrupted' };
    }
    return session.network.finish()
        ? { status: 'unknown', reason: 'blocked-network' }
        : { status: 'sent' };
}

export class PlaywrightAdapter implements BrowserPort {
    #browser: Browser | undefined;
    #session: Session | undefined;
    #snapshot: Snapshot | undefined;
    readonly #used = new Set<string>();

    async open(url: string, scope: Scope): Promise<void> {
        scope = scopeSchema.parse(scope);
        if (!within(url, scope.origin) || !safeRead(url)) throw new Error('blocked-navigation');
        this.#snapshot = undefined;
        await this.#session?.page.context().close();
        this.#session = undefined;
        this.#browser ??= await chromium.launch({ headless: true });
        const context = await this.#browser.newContext({
            serviceWorkers: 'block',
            acceptDownloads: false,
        });
        try {
            const network = new NetworkGuard(scope);
            await network.install(context);
            await context.addInitScript(installObserver);
            context.setDefaultTimeout(2000);
            const page = await context.newPage();
            const session: Session = { scope, page, network, stable: false };
            context.on('page', (popup) => {
                session.page = popup;
            });
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
            session.stable = await settle(session.page, network);
            if (!within(session.page.url(), scope.origin)) throw new Error('blocked');
            this.#session = session;
        } catch {
            await context.close();
            throw new Error('navigation-failed');
        }
    }

    async observe(): Promise<Observation> {
        const session = this.#session;
        if (!session || !within(session.page.url(), session.scope.origin))
            throw new Error('no-active-page');
        this.#snapshot = undefined;
        try {
            const { data } = await inspect(session.page);
            const revision = randomUUID();
            const snapshot = observationSchema.parse({
                ...data,
                stable: session.stable,
                network: session.network.take(),
                revision,
            });
            this.#snapshot = { revision, fingerprint: digest(data) };
            return snapshot;
        } catch {
            throw new Error('observation-failed');
        }
    }

    async screenshot(): Promise<Uint8Array | undefined> {
        const session = this.#session;
        if (
            session?.scope.screenshots !== true ||
            !within(session.page.url(), session.scope.origin)
        )
            return;
        try {
            return await maskedScreenshot(session.page);
        } catch {
            return;
        }
    }

    async dispatch(spec: ActionSpec, permit: Permit): Promise<DispatchResult> {
        const session = this.#session,
            snapshot = this.#snapshot;
        const invalid =
            this.#used.has(permit.attemptId) ||
            !permit.attemptId ||
            permit.candidateId !== spec.id ||
            !Number.isSafeInteger(permit.expiresAt) ||
            Date.now() >= permit.expiresAt;
        if (
            invalid ||
            !session ||
            snapshot?.revision !== permit.revision ||
            !allowed(session, spec, permit)
        )
            return { status: 'rejected', reason: 'invalid-permit' };
        this.#used.add(permit.attemptId);
        this.#snapshot = undefined;
        const binding = await current(session, snapshot, spec).catch(() => {
            return;
        });
        if (!binding || Date.now() >= permit.expiresAt)
            return { status: 'rejected', reason: 'stale-target' };
        return deliver(session, binding, permit.effect);
    }

    async close(): Promise<void> {
        this.#snapshot = undefined;
        this.#session = undefined;
        const browser = this.#browser;
        this.#browser = undefined;
        this.#used.clear();
        await browser?.close();
    }
}
