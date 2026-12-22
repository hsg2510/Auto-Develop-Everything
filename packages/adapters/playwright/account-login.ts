import { setTimeout as delay } from 'node:timers/promises';
import type { Locator, Page } from 'playwright';
import type { CredentialSource } from '@ade/ports';
import type { NetworkGuard } from './network.js';
import { accessTo } from './observation.js';
import { settle } from './stability.js';

export type Credentials = NonNullable<ReturnType<CredentialSource['read']>>;
export type LoginAttempt = 'accepted' | 'mfa' | 'rejected' | 'no-form';

const identifiers = [
    'input[autocomplete~=username]',
    'input[type=email]',
    'input:is([name*=user i],[name*=login i],[name*=email i],[name*=account i],[id*=user i],[id*=login i],[id*=email i]):not([type=hidden],[type=password],[type=checkbox],[type=search])',
    'input:is([type=text],[type=tel],:not([type]))',
];
const proceed = /^(?:log ?in|sign ?in|continue|next|로그인|계속|다음)/i;

function visiblePassword(page: Page): Locator {
    return page.locator('input[type=password]:visible').first();
}
async function identifier(area: Page | Locator): Promise<Locator | undefined> {
    for (const selector of identifiers) {
        const field = area.locator(selector).filter({ visible: true }).first();
        if ((await field.count()) > 0) return field;
    }
    return undefined;
}
async function submit(page: Page, field: Locator): Promise<void> {
    const inForm = await field.evaluate((el) => el instanceof HTMLInputElement && el.form !== null);
    const button = page.getByRole('button', { name: proceed }).first();
    const scripted = !inForm && (await button.count()) > 0;
    await (scripted ? button.click() : field.press('Enter'));
}
async function fillForm(page: Page, { id, secret }: Credentials): Promise<boolean> {
    let password = visiblePassword(page);
    if ((await password.count()) === 0) {
        const first = await identifier(page);
        if (!first) return false;
        await first.fill(id);
        await submit(page, first);
        await password.waitFor({ state: 'visible', timeout: 5000 });
        password = visiblePassword(page);
    } else {
        const form = page.locator('form').filter({ has: password });
        const area = (await form.count()) > 0 ? form.first() : page;
        const name = await identifier(area);
        await name?.fill(id);
    }
    await password.fill(secret);
    await submit(page, password);
    return true;
}
async function result(page: Page, network: NetworkGuard, origin: string): Promise<LoginAttempt> {
    // A scripted login may navigate shortly after its request has finished.
    for (let round = 0; round < 3; round++) {
        await settle(page, network);
        const target = { origin, status: network.status(page) };
        const access = await accessTo(page, target).catch(() => null);
        if (access?.kind === 'mfa-required') return 'mfa';
        if (access !== null && access?.kind !== 'login-required') return 'accepted';
        await delay(500);
    }
    return 'rejected';
}

/**
 * Submits a sandbox test account exactly once. Neither the values nor Playwright's own errors,
 * which quote them, leave this function.
 */
export async function signIn(
    page: Page,
    network: NetworkGuard,
    origin: string,
    credentials: Credentials
): Promise<LoginAttempt> {
    try {
        if (!(await fillForm(page, credentials))) return 'no-form';
    } catch {
        return 'no-form';
    }
    return result(page, network, origin);
}
