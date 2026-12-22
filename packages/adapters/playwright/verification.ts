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
type Evidence = Pick<SessionRequest, 'scope' | 'login' | 'protectedUrl'>;

interface Visit {
    readonly outcome: 'open' | 'wall' | 'mfa' | 'unreachable';
    readonly logout: boolean;
    readonly label: boolean;
}
const nowhere: Visit = { outcome: 'unreachable', logout: false, label: false };

async function visit(
    page: Page,
    { network }: GuardedContext,
    url: string,
    { scope, login }: Evidence
): Promise<Visit> {
    try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
        await settle(page, network);
        if (!within(page.url(), scope.origin)) return nowhere;
        const signals = await readSignals(page);
        const status = network.status(page);
        const access = accessOf(signals, { url: page.url(), status }, scope.origin);
        const label = login.label !== undefined && (await showsLabel(page, login.label));
        const found = { logout: signals.logout, label };
        if (access?.kind === 'mfa-required') return { outcome: 'mfa', ...found };
        const anonymous = access?.kind === 'login-required' || access?.kind === 'anonymous';
        return { outcome: anonymous || status === 401 ? 'wall' : 'open', ...found };
    } catch {
        return nowhere;
    }
}

function judge(visits: readonly Visit[], evidence: Evidence): Verdict {
    const [first] = visits;
    if (!first) return { status: 'unreachable' };
    if (first.outcome !== 'open') return { status: first.outcome };
    const logout = visits.some((item) => item.logout);
    const label = visits.some((item) => item.label);
    if (evidence.login.label !== undefined && !label) return { status: 'wrong-account' };
    if (!logout && !label) return { status: 'unproven' };
    return {
        status: 'verified',
        signals: [
            evidence.protectedUrl === undefined ? 'start-page-open' : 'protected-page-open',
            ...(logout ? ['logout-visible'] : []),
            ...(label ? ['account-label-visible'] : []),
        ],
    };
}

/**
 * Decides from the pages alone. The protected address must open without a login wall, and the
 * account must be recognizable there or on the start page. Nobody's claim is considered.
 */
export async function verifySession(guarded: GuardedContext, evidence: Evidence): Promise<Verdict> {
    const start = evidence.scope.origin + '/';
    const { label } = evidence.login;
    const visits: Visit[] = [];
    const page = await guarded.context.newPage();
    try {
        for (const url of new Set([evidence.protectedUrl ?? start, start])) {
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
