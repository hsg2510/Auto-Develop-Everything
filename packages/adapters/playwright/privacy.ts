import { createHash } from 'node:crypto';
import type { Page } from 'playwright';

const identifier = /(?:[\w.+-]+@[\w.-]+|[a-z\d_-]{24,}|(?:\+?\d[.\s()-]*){6,})/gi;
const credential =
    /(?:password|passcode|otp|one.?time|session|token|api[ _-]?key|auth(?:orization)?|cookie|secret|bearer|비밀번호|인증.?번호|인증.?코드|세션|토큰)/i;
// Run markers contain digits that must survive next to other numbers.
const marker = /((?<![a-z\d])ade-[a-z]{6}-[a-z\d]{1,6}(?![a-z\d]))/;
const personal =
    /(?:username|email|e-mail|phone|address|mobile|credit.card|cc-|birth|tel\b|전화|휴대폰|성명|주민|주소|이메일)/i;

export function digest(input: unknown): string {
    return createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 24);
}
export function confidential(input: string): boolean {
    return credential.test(input) || personal.test(input);
}
export function clean(raw: string, max = 160): string {
    const text = raw.slice(0, 4096).normalize('NFKC').replaceAll(/\s+/g, ' ').trim();
    if (credential.test(text) || personal.test(text) || /^\d{4,}$/u.test(text)) return '[private]';
    return text
        .split(marker)
        .map((part, index) =>
            index % 2 === 1
                ? part
                : part.replaceAll(identifier, '[private]').replaceAll(/https?:\/\/\S+/gi, '[url]')
        )
        .join('')
        .slice(0, max);
}
function safePath(path: string): string {
    const parts = path.split('/');
    return parts
        .map((part, i) => {
            const prev = parts[i - 1] ?? '';
            try {
                const value = decodeURIComponent(part);
                if (confidential(prev) || clean(value) !== value || /[?@#]/.test(value)) return '_';
                return part;
            } catch {
                return '_';
            }
        })
        .join('/');
}
export function safeUrl(raw: string): string {
    if (!URL.canParse(raw)) return 'blocked:';
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        return 'blocked:';
    const hash = url.hash.startsWith('#/')
        ? '#' + safePath(url.hash.slice(1).split('?')[0] ?? '')
        : '';
    return url.origin + safePath(url.pathname) + hash;
}
export function within(raw: string, origin: string): boolean {
    if (!URL.canParse(raw)) return false;
    const url = new URL(raw);
    return (
        ['https:', 'http:'].includes(url.protocol) &&
        url.origin === origin &&
        !url.username &&
        !url.password
    );
}
export async function maskedScreenshot(page: Page): Promise<Uint8Array | undefined> {
    const credentials = page.locator(
        'input[type=password], [autocomplete*=one-time], [autocomplete*=password]'
    );
    if ((await credentials.count()) > 0 || confidential(page.url())) return;
    const mask = page.locator(
        'input, textarea, [contenteditable], select, iframe, img, canvas, video, object, embed'
    );
    // The value stands next to its label, in the same row, list entry or group.
    const labels = page.getByText(new RegExp([credential.source, personal.source].join('|'), 'i'));
    const sensitive = page
        .getByText(new RegExp(identifier.source, 'i'))
        .or(labels)
        .or(labels.locator('xpath=..'));
    return page.screenshot({
        type: 'png',
        mask: [mask, sensitive],
        maskColor: '#52626a',
        animations: 'disabled',
        timeout: 2000,
    });
}
