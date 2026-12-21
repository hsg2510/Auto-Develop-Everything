import type { ActionSpec, Scope, Effect, Observation } from '@ade/contracts';
export type Decision = Readonly<
    { kind: 'Allow'; effect: Effect } | { kind: 'Deny' | 'Ask'; reason: string; effect: Effect }
>;
const external =
    /pay(?:ment)?|purchase|checkout|order now|subscribe|invite|send|share|publish|email|message|sign.?out|logout|disconnect|withdraw|unsubscribe|authorize|token|password|otp|checkout|ship|transfer|구매|결제|발송|전송|초대|공유|주문|로그아웃|탈퇴|인증|송금|게시|비밀번호/iu;
const destructive = /delete|remove|erase|destroy|purge|revoke|clear all|삭제|제거|비우기/iu;
const change =
    /save|edit|apply|change|submit|confirm|update|complete|enable|disable|upload|toggle|저장|변경|수정|확인|완료|적용|제출/iu;
const insert = /create|add|register|insert|duplicate|생성|등록|추가|만들기/iu;
const reversible =
    /^(?:view|open|show|close|more|less|hide|expand|collapse|details|next|previous|back|menu|help|about|cancel|search|filter|sort|preview|닫기|취소|열기|펼치기|접기|메뉴|더보기|상세|보기|검색|필터|정렬|도움말)(?:\s|$)/iu;
export function unsafeUrl(url: string): boolean {
    let target;
    try {
        target = decodeURIComponent(new URL(url).pathname);
    } catch {
        return true;
    }
    return [external, destructive, insert, change].some((x) => x.test(target));
}
function classify(a: ActionSpec): Effect {
    const label = a.name + ' ' + (a.href ?? '');
    if (a.sensitive || external.test(label)) return 'external';
    if (a.kind === 'hover' || a.kind === 'scroll' || a.key === 'Escape' || a.key === 'ArrowDown')
        return 'ui';
    if (a.kind === 'fill' || a.kind === 'select') return 'input';
    return clickEffect(a, label);
}
function clickEffect(a: ActionSpec, label: string): Effect {
    if (destructive.test(label)) return 'delete';
    if (insert.test(label)) return 'create';
    if (change.test(label) || a.checked !== undefined || a.submit === true || a.key === 'Enter')
        return 'update';
    if (a.href !== undefined) return 'read';
    if (a.role === 'tab' || a.expanded !== undefined || reversible.test(a.name)) return 'ui';
    return 'unknown';
}
function validTarget(scope: Scope, url: string): boolean {
    try {
        const target = new URL(url, scope.origin);
        return target.origin === scope.origin && !target.username && !target.password;
    } catch {
        return false;
    }
}
export class ExecutionPolicy {
    constructor(private readonly scope: Scope) {}
    evaluate(action: ActionSpec, observation: Observation): Decision {
        const effect = classify(action);
        const reason = this.blocked(action, observation, effect);
        if (reason !== undefined) return { kind: 'Deny', effect, reason };
        if (!observation.stable) return { kind: 'Ask', effect, reason: 'unstable' };
        if (action.disabled) return { kind: 'Ask', effect, reason: 'disabled' };
        const { environment, isolated, allow } = this.scope;
        const restricted = effect !== 'read' && effect !== 'ui';
        if (restricted && (!isolated || environment !== 'sandbox'))
            return { kind: 'Ask', effect, reason: 'isolation-required' };
        if (!allow.includes(effect)) return { kind: 'Ask', effect, reason: 'permission-' + effect };
        return { kind: 'Allow', effect };
    }
    private blocked(a: ActionSpec, o: Observation, e: Effect): string | undefined {
        if (!validTarget(this.scope, o.url) || !validTarget(this.scope, a.href ?? o.url))
            return 'outside-origin';
        if (e === 'external') return 'external-or-sensitive';
        if (a.ambiguous || o.actions.filter((other) => other.id === a.id).length !== 1)
            return 'ambiguous';
        // A button is the explicit submission path. Enter can trigger the same write
        // even when the visible submit control is disabled.
        if (
            a.key === 'Enter' &&
            o.actions.some(
                (b) => b.kind === 'click' && b.submit === true && b.context === a.context
            )
        )
            return 'explicit-submit-present';
        if (a.href !== undefined && unsafeUrl(new URL(a.href, o.url).href))
            return 'unsafe-navigation';
        return undefined;
    }
}
