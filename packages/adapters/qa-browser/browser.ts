import type { QaCheck, QaPage, QaStep } from '@ade/contracts';
import type { QaAccounts, QaBrowserPort, QaStepResult, QaVisit } from '@ade/ports';
import type { Browser } from 'playwright';
import { homeOf, tokensOf } from './addresses.js';
import { holds } from './checks.js';
import type { Reachable } from './guard.js';
import { Placeholders } from './placeholders.js';
import { capture, read } from './reading.js';
import { perform } from './steps.js';
import { bounded } from './timing.js';
import { VisitSession } from './visit.js';

// Upper bounds for a page that no longer answers. Ordinary work ends long before.
const LONGEST_STEP = 90_000;
const LONGEST_LOOK = 15_000;
const failed: QaStepResult = { status: 'failed', reason: 'failed' };

export interface QaBrowserParts {
    readonly accounts: QaAccounts;
    readonly reachable: Reachable | undefined;
    readonly running: () => Promise<Browser>;
}

/** Errors carry fixed words only. Those of Playwright would quote the page and its address. */
export class QaBrowser implements QaBrowserPort {
    #visit: VisitSession | undefined;
    #starting: Promise<VisitSession> | undefined;
    constructor(private readonly parts: QaBrowserParts) {}

    async open(visit: QaVisit): Promise<QaStepResult> {
        await this.close();
        const words = new Placeholders({
            unique: visit.unique,
            account: this.parts.accounts.read(visit.role),
            tokens: tokensOf(visit.entry),
        });
        const path = words.fill(visit.path, encodeURIComponent);
        const session = await this.#start(visit, words);
        if (path === undefined) return { status: 'failed', reason: 'account-missing' };
        return this.#step(session, () => session.enter(visit, path));
    }
    async act(step: QaStep): Promise<QaStepResult> {
        const session = this.#current();
        return this.#step(session, () => perform(session, step));
    }
    async read(): Promise<QaPage> {
        const session = this.#current();
        return this.#look(session, () => read(session));
    }
    async holds(check: QaCheck): Promise<boolean> {
        const session = this.#current();
        return this.#look(session, () => holds(session, check));
    }
    async capture(): Promise<Uint8Array | undefined> {
        const session = this.#current();
        return bounded(capture(session), LONGEST_LOOK).catch((): undefined => {
            return;
        });
    }
    async close(): Promise<void> {
        // Without this, closing in the middle of opening would leave a context behind.
        await this.#starting?.catch(() => null);
        const visit = this.#visit;
        this.#visit = undefined;
        await visit?.close().catch(() => {
            /* The browser has ended before its context. */
        });
    }

    async #start({ entry }: QaVisit, words: Placeholders): Promise<VisitSession> {
        const { reachable, running } = this.parts;
        const start = async () =>
            VisitSession.start(await running(), { home: homeOf(entry), words, reachable });
        // The shared process may end between the two calls. It is started again once.
        const starting = start().catch(start);
        this.#starting = starting;
        try {
            this.#visit = await starting;
            return this.#visit;
        } catch {
            throw new Error('browser-unavailable');
        } finally {
            this.#starting = undefined;
        }
    }
    #current(): VisitSession {
        if (!this.#visit) throw new Error('browser-not-open');
        return this.#visit;
    }
    async #step(session: VisitSession, work: () => Promise<QaStepResult>): Promise<QaStepResult> {
        try {
            return await bounded(work(), LONGEST_STEP);
        } catch {
            if (session.closed) throw new Error('browser-closed');
            return failed;
        }
    }
    async #look<T>(session: VisitSession, work: () => Promise<T>): Promise<T> {
        try {
            return await bounded(work(), LONGEST_LOOK);
        } catch {
            throw new Error(session.closed ? 'browser-closed' : 'page-unavailable');
        }
    }
}
