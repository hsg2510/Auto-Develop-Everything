import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type {
    BrowserPort,
    DispatchResult,
    MarkerReading,
    Permit,
    SessionRef,
    Shot,
} from '@ade/ports';
import { observationSchema, scopeSchema } from '@ade/contracts';
import type { ActionSpec, Appearance, Observation, Scope } from '@ade/contracts';
import { safeRead } from './addresses.js';
import { readAppearance } from './appearance.js';
import { ChromiumProcess } from './chromium.js';
import type { Binding } from './controls.js';
import { deliver, permitted, type PageSession } from './dispatch.js';
import { locateMarker, validMarker } from './marker.js';
import { accessTo, atWall, inspect, type PageContext } from './observation.js';
import { digest, within } from './privacy.js';
import { photograph } from './shot.js';
import { settle } from './stability.js';
import type { SessionVault } from './vault.js';

interface Snapshot {
    readonly revision: string;
    readonly fingerprint: string;
    readonly bindings: ReadonlyMap<string, Binding>;
}
export interface SharedBrowser {
    readonly process: ChromiumProcess;
    readonly vault: SessionVault;
}
/** Tells the caller to stop, unlike a page that merely failed to open. */
const REFUSED = 'rate-limited';
function target({ page, scope, network, album }: PageSession): PageContext {
    const live = scope.liveChanges === true;
    return { origin: scope.origin, status: network.status(page), album, live };
}
async function current(
    session: PageSession,
    stored: Snapshot,
    spec: ActionSpec
): Promise<Binding | undefined> {
    const now = await inspect(session.page, { ...target(session), brief: true });
    const binding = now.bindings.get(spec.id);
    if (stored.fingerprint !== digest(now.data) || !isDeepStrictEqual(binding?.action, spec))
        return;
    return binding;
}

/** One isolated browser context. Without a shared browser it runs its own process. */
export class PlaywrightAdapter implements BrowserPort {
    #own: ChromiumProcess | undefined;
    #session: PageSession | undefined;
    #snapshot: Snapshot | undefined;
    readonly #used = new Set<string>();

    constructor(private readonly shared?: SharedBrowser) {}

    async open(url: string, scope: Scope, session?: SessionRef): Promise<void> {
        scope = scopeSchema.parse(scope);
        if (!within(url, scope.origin) || !safeRead(url, scope.liveChanges))
            throw new Error('blocked-navigation');
        await this.#leave();
        const state = session && (await this.shared?.vault.load(session, scope));
        if (session && !state) throw new Error('session-unavailable');
        const memory = this.#process().memoryOf(scope);
        await memory.traffic.turn(scope.paceMs);
        if (memory.traffic.refused) throw new Error(REFUSED);
        const options = state === undefined ? {} : { state };
        const { context, network } = await this.#process().context(scope, options);
        try {
            const page = await context.newPage();
            const session: PageSession = { scope, page, network, ...memory, stable: false };
            context.on('page', (popup) => {
                session.page = popup;
            });
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
            session.stable = await settle(session.page, network, memory.book);
            if (network.refused || !within(session.page.url(), scope.origin))
                throw new Error('blocked');
            this.#session = session;
        } catch {
            await context.close();
            throw new Error(network.refused ? REFUSED : 'navigation-failed');
        }
    }

    async observe(): Promise<Observation> {
        const session = this.#active();
        this.#snapshot = undefined;
        try {
            const { data, live, bindings } = await inspect(session.page, target(session));
            const revision = randomUUID();
            const network = session.network.take();
            const outside = session.network.outside();
            const snapshot = observationSchema.parse({
                ...data,
                stable: session.stable,
                network: atWall(data.access) ? [] : network,
                revision,
                ...(live.length === 0 ? {} : { live }),
                ...(outside.length === 0 ? {} : { outside }),
            });
            this.#snapshot = { revision, fingerprint: digest(data), bindings };
            return snapshot;
        } catch {
            throw new Error('observation-failed');
        }
    }

    async screenshot(): Promise<Shot | undefined> {
        const session = this.#session;
        if (
            session?.scope.screenshots !== true ||
            !within(session.page.url(), session.scope.origin)
        )
            return;
        try {
            if (atWall(await accessTo(session.page, target(session)))) return;
            const controls = this.#snapshot?.bindings.values() ?? [];
            return await photograph(session.page, controls, async (data, size) =>
                this.#process().shrink(data, size)
            );
        } catch {
            return;
        }
    }

    async appearance(): Promise<Appearance | undefined> {
        const session = this.#active();
        if (atWall(await accessTo(session.page, target(session)))) return;
        return readAppearance(session.page);
    }

    async locate(marker: string): Promise<MarkerReading> {
        if (!validMarker(marker)) throw new Error('invalid-marker');
        const { page, scope } = this.#active();
        try {
            return await locateMarker(page, scope.origin, marker);
        } catch {
            throw new Error('observation-failed');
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
            !permitted(session, spec, permit)
        )
            return { status: 'rejected', reason: 'invalid-permit' };
        this.#used.add(permit.attemptId);
        this.#snapshot = undefined;
        if (spec.href !== undefined) await session.traffic.turn(session.scope.paceMs);
        const binding = await current(session, snapshot, spec).catch(() => {
            return;
        });
        if (!binding || Date.now() >= permit.expiresAt)
            return { status: 'rejected', reason: 'stale-target' };
        return deliver(session, binding, permit);
    }

    async close(): Promise<void> {
        await this.#leave();
        const own = this.#own;
        this.#own = undefined;
        this.#used.clear();
        await own?.close();
    }

    #active(): PageSession {
        const session = this.#session;
        if (!session || !within(session.page.url(), session.scope.origin))
            throw new Error('no-active-page');
        return session;
    }

    #process(): ChromiumProcess {
        if (this.shared) return this.shared.process;
        this.#own ??= new ChromiumProcess();
        return this.#own;
    }

    async #leave(): Promise<void> {
        const session = this.#session;
        this.#snapshot = undefined;
        this.#session = undefined;
        await session?.page.context().close();
    }
}
