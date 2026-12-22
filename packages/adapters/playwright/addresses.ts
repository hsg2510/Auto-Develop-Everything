import { within } from './privacy.js';

const unsafe =
    /(?:^|[^a-z])(log[-_]?out|sign[-_]?(?:out|in)|oauth|auth|login|unsubscribe|remove|delete|create|send|invite|update|write|reset|checkout|pay|payment|confirm|purchase|transfer|revoke|token|password|approve|reject|cancel|dismiss|deactivate|destroy|erase|purge)(?:$|[^a-z])|결제|탈퇴|제거|삭제|로그인|전송|구매|해지/i;
// Harmless as the name of a page, but not behind the identifier of a record.
const changesRecord =
    /\/[^/]*\d[^/]*\/(?:accept|activate|archive|clear|close|complete|decline|disable|enable|publish|restore)(?:$|[/?])/i;
const account =
    /(?:^|[^a-z])(?:log[-_]?(?:in|out|off)|sign[-_]?(?:in|out|off)|oauth|auth|token|password|otp|mfa|2fa)(?:$|[^a-z])|로그인|로그아웃/i;
const entry =
    /^(?:[a-z]+[-_])?(?:log[-_]?in|sign[-_]?in|로그인)(?:[-_](?:form|page))?(?:\.[a-z]{2,5})?$/i;
const secretKey = /token|code|ticket|otp|key|secret|pass/i;

/** Separates the words of `removeUser`, which would otherwise look like a single one. */
function words(address: string): string {
    return decodeURIComponent(address).replaceAll(/([a-z\d])([A-Z])/g, '$1-$2');
}
export function safeRead(url: string): boolean {
    try {
        const { pathname, search } = new URL(url);
        const address = words(pathname + search);
        return !unsafe.test(address) && !changesRecord.test(address);
    } catch {
        return false;
    }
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
