import type { Page } from 'playwright';
import type { SessionRequest } from '@ade/ports';
import type { GuardedContext } from './chromium.js';
import { accessOf, readSignals, showsLabel } from './signals.js';
import { within } from './privacy.js';
import { settle } from './stability.js';

export type Verdict =
    | { readonly status: 'verified'; readonly signals: readonly string[] }
    // `wall`: a login is still required. `mfa`: a code is still required. `unproven`: no wall, but
    // also no sign of an account. `unreachable`: the service did not answer.
    | { readonly status: 'wall' | 'mfa' | 'wrong-account' | 'unproven' | 'unreachable' };
type Evidence = Pick<SessionRequest, 'scope' | 'login' | 'protectedUrl' | 'offeredUrl'>;

interface Visit {
    readonly outcome: 'open' | 'wall' | 'mfa' | 'unreachable';
    readonly logout: boolean;
    readonly label: boolean;
    // The page that offers the login to visitors opened without the offer.
    readonly gone: boolean;
}
const nowhere: Visit = { outcome: 'unreachable', logout: false, label: false, gone: false };

async function visit(
    page: Page,
    { network }: GuardedContext,
    url: string,
    { scope, login, offeredUrl }: Evidence
): Promise<Visit> {
    try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
        await settle(page, network);
        if (!within(page.url(), scope.origin)) return nowhere;
        const signals = await readSignals(page);
        const status = network.status(page);
        const access = accessOf(signals, { url: page.url(), status }, scope.origin);
        const label = login.label !== undefined && (await showsLabel(page, login.label));
        const found = { logout: signals.logout, label, gone: false };
        if (access?.kind === 'mfa-required') return { outcome: 'mfa', ...found };
        const anonymous = access?.kind === 'login-required' || access?.kind === 'anonymous';
        if (anonymous || status === 401) return { outcome: 'wall', ...found };
        const gone = url === offeredUrl && access?.kind !== 'forbidden' && (status ?? 0) < 400;
        return { outcome: 'open', ...found, gone };
    } catch {
        return nowhere;
    }
}

/** Many services hide the logout in a menu. Then only the missing login offer is left as a sign. */
const OFFER_GONE = 'login-offer-gone';
function judge(visits: readonly Visit[], evidence: Evidence): Verdict {
    const [first] = visits;
    if (!first) return { status: 'unreachable' };
    if (first.outcome !== 'open') return { status: first.outcome };
    const logout = visits.some((item) => item.logout);
    const label = visits.some((item) => item.label);
    const gone = visits.some((item) => item.gone) && visits.every((v) => v.outcome === 'open');
    if (evidence.login.label !== undefined && !label) return { status: 'wrong-account' };
    if (!logout && !label && !gone) return { status: 'unproven' };
    return {
        status: 'verified',
        signals: [
            evidence.protectedUrl === undefined ? 'start-page-open' : 'protected-page-open',
            ...(logout ? ['logout-visible'] : []),
            ...(label ? ['account-label-visible'] : []),
            ...(gone && !logout && !label ? [OFFER_GONE] : []),
        ],
    };
}
export function needsComparison(verdict: Verdict): boolean {
    return verdict.status === 'verified' && verdict.signals.includes(OFFER_GONE);
}

/**
 * Decides from the pages alone. The protected address must open without a login wall, and the
 * account must be recognizable there or on the start page. Nobody's claim is considered.
 */
export async function verifySession(guarded: GuardedContext, evidence: Evidence): Promise<Verdict> {
    const start = evidence.scope.origin + '/';
    const { protectedUrl, offeredUrl = start } = evidence;
    const { label } = evidence.login;
    const visits: Visit[] = [];
    const page = await guarded.context.newPage();
    try {
        for (const url of new Set([protectedUrl ?? offeredUrl, offeredUrl, start])) {
            const seen = await visit(page, guarded, url, evidence);
            visits.push(seen);
            const proven = label === undefined ? seen.logout : seen.label;
            if (seen.outcome !== 'open' || proven) break;
        }
        return judge(visits, evidence);
    } finally {
        await page.close().catch(() => {
            /* Closed together with its window. */
        });
    }
}
/** What the same page shows without a session. Only a `wall` makes the missing offer a proof. */
export async function visitAsGuest(
    guest: GuardedContext,
    evidence: Evidence
): Promise<Visit['outcome']> {
    if (evidence.offeredUrl === undefined) return 'unreachable';
    const page = await guest.context.newPage();
    const { outcome } = await visit(page, guest, evidence.offeredUrl, evidence);
    return outcome;
}
