import { z } from 'zod';
import type { Page } from 'playwright';
import type { Access } from '@ade/contracts';
import { entryAddress, loginPage } from './addresses.js';
import { clean } from './privacy.js';

const signalsSchema = z.object({
    password: z.boolean(),
    // The password field belongs to a form, so the page can submit it.
    form: z.boolean(),
    code: z.boolean(),
    logout: z.boolean(),
    // Address of the visible login entry, empty for a control without one.
    login: z.string().nullable(),
    denied: z.boolean(),
});
export type PageSignals = z.infer<typeof signalsSchema>;

// The following functions are serialized by Playwright. Keep them free of host captures.
// They report only which kinds of controls are visible, never a field value.
function codeFields() {
    const visible = { opacityProperty: true, visibilityProperty: true };
    const oneTime =
        /\botp\b|one.?time|verification.?code|authenticat(?:ion|or).?code|\b2fa\b|\bmfa\b|\btotp\b|인증\s?(?:번호|코드)/i;
    const codes = [...document.querySelectorAll('input')].filter((el) => {
        if (!el.checkVisibility(visible)) return false;
        const labels = [...(el.labels ?? [])].map((item) => item.textContent);
        const label = el.getAttribute('aria-label') ?? '';
        return (
            el.autocomplete.includes('one-time-code') ||
            (['text', 'tel', 'number'].includes(el.type) &&
                oneTime.test([el.name, el.id, el.placeholder, label, ...labels].join(' ')))
        );
    });
    return { code: codes.length > 0 };
}
function passwordFields() {
    const visible = { opacityProperty: true, visibilityProperty: true };
    const passwords = [
        ...document.querySelectorAll<HTMLInputElement>('input[type=password]'),
    ].filter(
        (el) =>
            el.checkVisibility(visible) &&
            el.autocomplete !== 'new-password' &&
            !el.autocomplete.includes('one-time-code')
    );
    // Terms that can only be read and the hidden answer of a robot check also stand in logins.
    const texts = [
        ...document.querySelectorAll(
            'textarea:not([readonly],[disabled]),[contenteditable]:not([contenteditable=false])'
        ),
    ].filter((el) => el.checkVisibility(visible));
    // Without a form, whatever shares the closest button with the field belongs to it.
    const areaOf = (el: HTMLInputElement) => {
        let area = el.form ?? el.parentElement;
        const button =
            'a,button,[role=button],[onclick],input:is([type=submit],[type=button],[type=image])';
        while (area && !el.form && !area.querySelector(button)) area = area.parentElement;
        return area;
    };
    const asking = passwords.filter((el) => {
        // Sign-up and password-change forms ask for the password twice.
        if (passwords.filter((other) => other.form === el.form).length > 1) return false;
        // Visitors choose one along with their text, to change or remove it later.
        const area = areaOf(el);
        return area === null || !texts.some((text) => area.contains(text));
    });
    return { password: asking.length > 0, form: asking.some((el) => el.form !== null) };
}
function sessionControls() {
    const visible = { opacityProperty: true, visibilityProperty: true };
    const controls = [
        ...document.querySelectorAll<HTMLElement>(
            'a,button,[role=button],[role=link],[role=menuitem],input[type=submit],input[type=button]'
        ),
    ].filter((el) => el.checkVisibility(visible));
    const named = (pattern: RegExp) =>
        controls.filter((el) => {
            const value = el instanceof HTMLInputElement ? el.value : el.textContent;
            const name = (el.getAttribute('aria-label') ?? value).replaceAll(/\s+/g, ' ').trim();
            return name.length <= 60 && pattern.test(name);
        });
    const logout = named(/^(?:log|sign)[\s-]?(?:out|off)\b|(?:^|\s)로그아웃(?:하기)?$/i);
    const entries = named(/^(?:log|sign)[\s-]?in\b|(?:^|\s)로그인(?:하기|하러 가기)?$/i);
    const links = entries.flatMap((el) => (el instanceof HTMLAnchorElement ? [el.href] : []));
    return {
        logout: logout.length > 0,
        login: entries.length > 0 ? (links[0] ?? '') : null,
    };
}
function deniedPage() {
    const pattern =
        /^(?:(?:error\s*)?(?:401|403)\b.*|(?:access|permission) (?:denied|required)\b.*|forbidden|not authorized|unauthorized|you (?:do not|don.t) have (?:permission|access)\b.*|.{0,20}권한이\s*(?:없습니다|없어요|없음|필요합니다).*|.{0,10}접근이?\s*(?:거부|제한)(?:되었습니다|됨|됐습니다).*)$/i;
    const titles = [...document.querySelectorAll('h1,h2,[role=heading]')]
        .filter((el) => el.checkVisibility())
        .map((el) => el.textContent);
    return {
        denied: [document.title, ...titles].some((value) =>
            pattern.test(value.replaceAll(/\s+/g, ' ').trim())
        ),
    };
}
function explanations() {
    const pattern =
        /없습니다|없어요|없음|비어\s?있|먼저|필요합니다|필요해요|하세요|주세요|해야|\b(?:no|nothing)\b.*\b(?:yet|found|available|here|to show|match(?:es|ing)?|selected)\b|\bthere (?:are|is) no\b|\bis empty\b|\bfirst\b|\brequired\b|\bmust\b|\bneeds? (?:to|an?)\b|\bbefore you\b|\buntil you\b|\bget started\b|\bhaven.t\b/i;
    const candidates =
        'p,td,dd,li,small,figcaption,div,span,strong,em,[role=status],[role=alert],[role=note]';
    const found = new Set<string>();
    for (const el of document.querySelectorAll<HTMLElement>(candidates)) {
        if (globalThis.window.__ade?.inside(el) === true) continue;
        if (el.closest('a,button,label,select,textarea,nav,script,style,[role=button]')) continue;
        const own = [...el.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== ''
        );
        if (!own || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
            continue;
        const text = el.textContent.replaceAll(/\s+/g, ' ').trim();
        if (text.length >= 4 && text.length <= 300 && pattern.test(text)) found.add(text);
        if (found.size >= 40) break;
    }
    return [...found];
}
function labelShown(label: string) {
    const escaped = label.trim().replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
    const pattern = new RegExp(String.raw`(?<![\p{L}\p{N}])${escaped}(?![A-Za-z0-9])`, 'iu');
    // The expected name inside a content record may belong to somebody else.
    const records =
        'tr,article,[role=row],main li,main [role=listitem],option,textarea,script,style';
    return [...document.body.querySelectorAll<HTMLElement>('*')].some((el) => {
        const own = [...el.childNodes]
            .filter((node) => node.nodeType === Node.TEXT_NODE)
            .map((node) => node.textContent);
        const values = [...own, el.getAttribute('aria-label')];
        return (
            values.some((value) => value !== null && pattern.test(value)) &&
            el.closest(records) === null &&
            el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        );
    });
}

export async function readSignals(page: Page): Promise<PageSignals> {
    const [codes, passwords, controls, denied]: unknown[] = await Promise.all([
        page.evaluate(codeFields),
        page.evaluate(passwordFields),
        page.evaluate(sessionControls),
        page.evaluate(deniedPage),
    ]);
    return signalsSchema.parse(Object.assign({}, codes, passwords, controls, denied));
}
export async function readNotices(page: Page): Promise<readonly string[]> {
    const raw = z.array(z.string()).parse(await page.evaluate(explanations));
    const notices = raw.map((value) => clean(value, 200)).filter((v) => v !== '[private]');
    return [...new Set(notices)].filter(Boolean).slice(0, 8);
}
export async function showsLabel(page: Page, label: string): Promise<boolean> {
    return z.boolean().parse(await page.evaluate(labelShown, label));
}

function located(kind: Access['kind'], raw: string, origin: string): Access {
    const loginUrl = entryAddress(raw, origin);
    return loginUrl === undefined ? { kind } : { kind, loginUrl };
}
/** Undefined when the page says nothing about a session. */
export function accessOf(
    signals: PageSignals,
    page: { readonly url: string; readonly status: number | undefined },
    origin: string
): Access | undefined {
    const { code, logout, login, denied } = signals;
    // A lone field without a form or a login control does not hide the rest of the page.
    const password = signals.password && (signals.form || login !== null);
    if (code && !password) return { kind: 'mfa-required' };
    if (!logout && (password || loginPage(page.url)))
        return located('login-required', page.url, origin);
    if (denied || page.status === 401 || page.status === 403)
        return logout ? { kind: 'forbidden' } : located('forbidden', login ?? '', origin);
    if (logout) return { kind: 'signed-in' };
    return login === null ? undefined : located('anonymous', login, origin);
}
