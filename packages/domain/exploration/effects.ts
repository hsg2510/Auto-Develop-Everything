import type { ActionSpec, Effect } from '@ade/contracts';

const external =
    /pay(?:ment)?|purchase|checkout|order now|subscribe|invite|send|share|publish|email|message|sign.?out|logout|disconnect|withdraw|unsubscribe|authorize|token|password|otp|checkout|ship|transfer|구매(?!\s*(?:평|후기|내역|문의))|결제|발송|전송|초대|공유|주문(?!\s*(?:내역|조회))|로그아웃|탈퇴|인증|송금|게시|비밀번호/iu;
// The part of the above that a person decides on every time, also on a service of their own.
const payment =
    /(?<![a-z])pay(?:ments?)?(?![a-z])|purchase|checkout|order now|place (?:the |your |an )?order|(?<![a-z])buy(?![a-z])|subscribe|donat|refund|withdraw|transfer|결제|송금|이체|충전|환불|후원|구독|구매(?!\s*(?:평|후기|내역|문의))|주문(?!\s*(?:내역|조회))/iu;
// The part that would end the session or the account, or that belongs to the session flow.
const account =
    /sign.?out|sign.?up|logout|disconnect|unsubscribe|authorize|token|password|otp|로그아웃|탈퇴|인증|비밀번호|회원\s*가입/iu;
const destructive = /delete|remove|erase|destroy|purge|revoke|clear all|삭제|제거|비우기/iu;
const change =
    /save|edit|apply|change|submit|confirm|update|complete|enable|disable|upload|toggle|\bapprove\b|\breject\b|승인하기|반려하기|거절하기|저장|변경|수정|확인|완료|적용|제출/iu;
const insert = /create|add|register|insert|duplicate|생성|등록|추가|만들기/iu;
// These only name a page when they are links.
const request = /신청|접수|예약/u;
const delivery =
    /invite|send|share|publish|email|message|발송|전송|초대|공유|게시|보내기|글쓰기|작성/iu;
// The browser reports whether a box is ticked only once it is.
const tickable = /^(?:checkbox|switch|radio|menuitemcheckbox|menuitemradio)$/u;
// Signing in belongs to the session flow, which verifies the result on its own.
const login =
    /(?<!블)로그인(?!\s*(?:기록|이력|내역))|\b(?:log|sign)[\s-]?in\b(?!\s+(?:history|activity|records?))/iu;
const loginPath = /\/(?:log|sign)[-_]?in(?:[/?#]|$)/iu;
const reversible =
    /^(?:view|open|show|close|more|less|hide|expand|collapse|details|next|previous|back|menu|help|about|cancel|search|filter|sort|preview|닫기|취소|열기|펼치기|접기|메뉴|더보기|상세|보기|검색|필터|정렬|도움말)(?:\s|$)/iu;
const lookup = /search|\bfind\b|filter|검색|찾기|조회|필터/iu;
const form = /(?:^| \/ )(?:form|(?:alert)?dialog)\b/iu;

function pathOf(url: string): string | undefined {
    try {
        return decodeURIComponent(new URL(url).pathname);
    } catch {
        return undefined;
    }
}
/** Addresses that may do more than show a page. With `live` only what a person has to decide. */
export function unsafeUrl(url: string, live = false): boolean {
    const target = pathOf(url);
    if (target === undefined) return true;
    const rules = live ? [payment, account, destructive] : [external, destructive, insert, change];
    return rules.some((rule) => rule.test(target));
}
function plainLink({ href }: ActionSpec, live: boolean): boolean {
    return href !== undefined && /^https?:/iu.test(href) && !unsafeUrl(href, live);
}
function labelOf(a: ActionSpec): string {
    return a.name + ' ' + (a.href ?? '');
}
function entersAccount(a: ActionSpec): boolean {
    return login.test(a.name) || loginPath.test(a.href ?? '');
}
/** A question that shows its answer only mentions what its name is about. */
function unfolds({ role, kind, href }: ActionSpec): boolean {
    return role === 'disclosure' && kind === 'click' && href === undefined;
}
/** Nothing a run decides on its own: money, sessions and private values. */
function barred(a: ActionSpec, label: string, live: boolean): boolean {
    const named = live ? account.test(label) || costs(a, label) : external.test(label);
    return a.sensitive || entersAccount(a) || named;
}
/** A link that only leads to a page costs nothing, whatever its name says. */
function costs(a: ActionSpec, label: string): boolean {
    return payment.test(label) && !plainLink(a, true);
}
/** What using the control probably does. `live` accepts lasting changes other than payments. */
function effectOf(a: ActionSpec, live = false): Effect {
    // Nothing tells what a drawn shape does. Its name only describes the picture.
    if (a.visual) return a.sensitive ? 'external' : 'unknown';
    if (!a.sensitive && unfolds(a)) return 'ui';
    const label = labelOf(a);
    if (barred(a, label, live)) return 'external';
    if (a.kind === 'fill' || a.kind === 'select') return 'input';
    const moves = a.kind === 'hover' || a.kind === 'scroll';
    return moves || a.key === 'Escape' || a.key === 'ArrowDown'
        ? 'ui'
        : clickEffect(a, label, live);
}
/** A link to its own page leads nowhere. A script decides what it does, as for a button. */
function asButton(a: ActionSpec, url: string): ActionSpec {
    if (a.href === undefined || a.href !== url) return a;
    const { href: _own, ...button } = a;
    return button;
}
/** The effect of a control on the page with this address. */
export function effectAt(a: ActionSpec, url: string, live = false): Effect {
    const effect = effectOf(asButton(a, url), live);
    // Where nothing may change, following such a link is still as harmless as any other.
    return live || ['create', 'update', 'delete'].includes(effect) ? effect : effectOf(a);
}
/**
 * Whether using the control may take money. On a payment page or in a payment form this holds for
 * every button that does more than change the view, because a mere "OK" can place the order.
 */
export function pays(action: ActionSpec, url: string): boolean {
    const a = asButton(action, url);
    if (a.sensitive || entersAccount(a) || unfolds(a)) return false;
    if (costs(a, labelOf(a))) return true;
    if (!payment.test(a.context) && !payment.test(pathOf(url) ?? '')) return false;
    return ['create', 'update', 'unknown'].includes(effectOf(a, true));
}
function creates(a: ActionSpec, label: string, live: boolean): boolean {
    // Where changes are accepted, a link is judged by its address alone.
    if (a.href !== undefined) return insert.test(label) && !(live && plainLink(a, live));
    return insert.test(label) || request.test(a.name) || (live && delivery.test(a.name));
}
function updates(a: ActionSpec, label: string): boolean {
    const keeps = a.checked !== undefined || tickable.test(a.role);
    return change.test(label) || keeps || a.submit === true || a.key === 'Enter';
}
function clickEffect(a: ActionSpec, label: string, live: boolean): Effect {
    if (destructive.test(label)) return 'delete';
    if (creates(a, label, live)) return 'create';
    // A link says in its address where it leads. Its name may still speak of a change.
    const link = plainLink(a, live) && a.submit !== true && a.checked === undefined;
    if (!link && updates(a, label)) return 'update';
    if (a.href !== undefined) return 'read';
    const shown = a.role === 'tab' || a.expanded !== undefined || reversible.test(a.name);
    return shown ? 'ui' : 'unknown';
}
/** The control is meant to send something, so trying it without that would only cause an error. */
export function sends(a: ActionSpec, effect: Effect): boolean {
    if (effect === 'create') return true;
    // Looking something up needs no change, and only then can its results be visited again.
    if (lookup.test(a.name + ' ' + a.context)) return false;
    if (a.submit === true || a.key === 'Enter') return true;
    return effect === 'update' && form.test(a.context);
}
