import { within } from './privacy.js';

const unsafe =
    /(?:^|[^a-z])(log[-_]?out|sign[-_]?(?:out|in)|oauth|auth|login|unsubscribe|remove|delete|create|send|invite|update|write|reset|checkout|pay|payment|confirm|purchase|transfer|revoke|token|password|approve|reject|cancel|dismiss|deactivate|destroy|erase|purge)(?:$|[^a-z])|결제|탈퇴|제거|삭제|로그인|전송|구매|해지/i;
// Pages that merely lead to a change may be opened when changes are accepted.
const unsafeLive =
    /(?:^|[^a-z])(log[-_]?out|sign[-_]?(?:out|in)|oauth|auth|login|unsubscribe|remove|delete|checkout|pay|payment|purchase|transfer|revoke|token|password|deactivate|destroy|erase|purge)(?:$|[^a-z])|결제|탈퇴|제거|삭제|로그인|구매|해지/i;
const payment =
    /(?:^|[^a-z])(?:checkouts?|pay|payments?|billing|purchases?|orders?|transfers?|refunds?|donations?|subscribe|subscriptions?)(?:$|[^a-z])|결제|구매|주문|송금|환불/i;
// Harmless as the name of a page, but not behind the identifier of a record.
const changesRecord =
    /\/[^/]*\d[^/]*\/(?:accept|activate|archive|clear|close|complete|decline|disable|enable|publish|restore)(?:$|[/?])/i;
const account =
    /(?:^|[^a-z])(?:log[-_]?(?:in|out|off)|sign[-_]?(?:in|out|off)|oauth|auth|token|password|otp|mfa|2fa)(?:$|[^a-z])|로그인|로그아웃/i;
const entry =
    /^(?:[a-z]+[-_])?(?:log[-_]?in|sign[-_]?in|로그인)(?:[-_](?:form|page))?(?:\.[a-z]{2,5})?$/i;
const endings: Readonly<Record<string, RegExp>> = { script: /\.m?js$/i, stylesheet: /\.css$/i };
const version = /^(?:\?(?:(?:v|ver|version|dpl)=[\w.-]*|[\da-f]{6,}))?$/i;
const secretKey = /token|code|ticket|otp|key|secret|pass/i;

/** Separates the words of `removeUser`, which would otherwise look like a single one. */
function words(address: string): string {
    return decodeURIComponent(address).replaceAll(/([a-z\d])([A-Z])/g, '$1-$2');
}
export function safeRead(url: string, live = false): boolean {
    try {
        const { pathname, search } = new URL(url);
        const address = words(pathname + search);
        return !(live ? unsafeLive : unsafe).test(address) && !changesRecord.test(address);
    } catch {
        return false;
    }
}
/**
 * A script or style that the browser fetches to build a page. Its name tells what the page is about,
 * not what the request does. Both the use and the ending must fit: a page may name any address as a
 * script, and a service may answer other requests at an address that ends like one. A query that
 * says more than the version may name a record to change.
 */
export function pageFile(url: string, use: string): boolean {
    if (!URL.canParse(url)) return false;
    const { pathname, search } = new URL(url);
    return endings[use]?.test(pathname) === true && version.test(search);
}
/** Addresses that may take money. They are used only for a payment the user agreed to. */
export function paymentAddress(url: string): boolean {
    try {
        return payment.test(words(new URL(url).pathname));
    } catch {
        return true;
    }
}
/** Whether a link may be judged by its name. The others count as private. */
export function approachable(url: string, live: boolean): boolean {
    return safeRead(url, live) || (live && paymentAddress(url));
}
/** Addresses that start or end a session. Exploration never writes to them. */
export function accountAddress(url: string): boolean {
    try {
        return account.test(words(new URL(url).pathname));
    } catch {
        return true;
    }
}
function route(url: URL): string {
    const hash = url.hash.startsWith('#/') ? (url.hash.split('?')[0] ?? '') : '';
    return url.pathname + hash;
}
/** Whether two addresses name one page. `#reviews` is a place within a page, `#/reviews` another page. */
export function samePage(one: string, other: string): boolean {
    const [a, b] = [one, other].map((raw) => {
        const { origin, pathname, search, hash } = new URL(raw);
        return origin + pathname + search + (hash.startsWith('#/') ? hash : '');
    });
    return a === b;
}
/** A login form's address. One-time links that would change the session do not qualify. */
export function loginPage(raw: string): boolean {
    try {
        const url = new URL(raw);
        const segments = decodeURIComponent(route(url)).split(/[/#]+/).filter(Boolean);
        const others = segments.filter((part) => !entry.test(part) && !/^auth$/i.test(part));
        const named = segments.length > others.length;
        const last = segments.at(-1) ?? '';
        return (
            named &&
            (segments.some((part) => entry.test(part)) || /^auth$/i.test(last)) &&
            !unsafe.test('/' + others.join('/')) &&
            [...url.searchParams.keys()].every((key) => !secretKey.test(key))
        );
    } catch {
        return false;
    }
}
/** Same-origin address without a query. Undefined when it may carry an identifier. */
export function entryAddress(raw: string, origin: string): string | undefined {
    if (!within(raw, origin)) return;
    const path = route(new URL(raw));
    if (path.split('/').some((part) => part.length >= 24 || /[@%]/.test(part))) return;
    return origin + path;
}
