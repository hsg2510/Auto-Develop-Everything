import type { ActionSpec, Effect, UIState } from '@ade/contracts';
import { plain } from './wording.js';

const external =
    /pay(?:ment)?|purchase|checkout|order now|subscribe|invite|send|share|publish|email|message|\bsign.?(?:in|up|out)\b|\blog.?(?:in|out)\b|disconnect|withdraw|authorize|token|password|otp|ship|transfer|구매|결제|발송|전송|초대|공유|주문|로그인|로그아웃|회원가입|탈퇴|인증|송금|게시|비밀번호/iu;
const removal = /delete|remove|erase|destroy|purge|revoke|clear all|삭제|제거|비우기/iu;
const insert =
    /create|add|register|insert|duplicate|\bnew\b|생성|등록|추가|만들기|작성|(?:^|[^\p{L}])새 /iu;
const change =
    /save|edit|apply|change|submit|confirm|update|complete|enable|disable|upload|toggle|저장|변경|수정|확인|완료|적용|제출/iu;
// As a link these only name the page with the form.
const request = /신청|접수|예약/u;
// Reaches other people. Used only where the user accepts lasting changes.
const delivery = /invite|send|share|publish|email|message|발송|전송|초대|공유|게시|보내기/iu;
const restricted =
    /pay(?:ment)?|purchase|checkout|order now|subscribe|\bsign.?(?:in|up|out)\b|\blog.?(?:in|out)\b|disconnect|withdraw|authorize|token|password|otp|transfer|구매|결제|주문|로그인|로그아웃|회원가입|탈퇴|인증|송금|비밀번호/iu;
const lookup = /search|filter|sort|find|검색|필터|정렬|조회/iu;

const tickable = new Set(['checkbox', 'switch', 'radio', 'menuitemcheckbox', 'menuitemradio']);
/** The browser reports whether a box is ticked only once it is, so its role decides. */
export function isTick({ kind, role }: ActionSpec): boolean {
    return kind === 'click' && tickable.has(role);
}
function isToggle(action: ActionSpec): boolean {
    return action.checked !== undefined || isTick(action);
}
/** Expected effect of a planned step. The execution policy still decides on its own. */
export function expectedEffect(action: ActionSpec): Effect {
    if (action.sensitive || external.test(action.name)) return 'external';
    if (action.kind === 'hover' || action.kind === 'scroll') return 'ui';
    if (action.kind === 'fill' || action.kind === 'select') return 'input';
    return pressed(action);
}
function pressed(action: ActionSpec): Effect {
    // A question that shows its answer only mentions what its name is about.
    if (action.role === 'disclosure' && action.href === undefined) return 'ui';
    if (removal.test(action.name)) return 'delete';
    if (lookup.test(action.name)) return 'ui';
    if (insert.test(action.name)) return 'create';
    if (action.href === undefined && request.test(action.name)) return 'create';
    if (change.test(action.name) || action.submit === true || isToggle(action)) return 'update';
    if (action.href !== undefined) return 'read';
    return action.role === 'tab' || action.expanded !== undefined ? 'ui' : 'unknown';
}
/** Submits something to other people, and nothing that a person has to decide. */
export function delivers({ name, sensitive, href }: ActionSpec): boolean {
    return !sensitive && href === undefined && delivery.test(name) && !restricted.test(name);
}
export function usable(action: ActionSpec): boolean {
    return !action.sensitive && !action.ambiguous && expectedEffect(action) !== 'external';
}

const recordRegion = /^(?:row|tr|li|listitem|article)\b/iu;
export function regions(context: string): readonly string[] {
    return context.split(' / ').filter((part) => part !== '');
}
/** The innermost region that stands for one record, such as a table row. */
export function recordOf(context: string): string | undefined {
    return regions(context).findLast((part) => recordRegion.test(part));
}
export function labelOf(region: string): string {
    return plain(region.replace(/^\S+/u, ''));
}

export interface Field {
    readonly name: string;
    // One entry for a text field and one per option for a select.
    readonly actions: readonly ActionSpec[];
    readonly required: boolean;
    readonly complete: boolean;
}
export interface FormGroup {
    readonly key: string;
    readonly fields: readonly Field[];
    readonly submits: readonly ActionSpec[];
}

function groupKey(context: string): string {
    const parts = regions(context);
    const form = parts.findLastIndex((part) => /^form\b/iu.test(part));
    const dialog = parts.findLastIndex((part) => /^(?:alert)?dialog\b/iu.test(part));
    const end = form === -1 ? dialog : form;
    return end === -1 ? context : parts.slice(0, end + 1).join(' / ');
}
const placeholder = /^(?:[^\p{L}\p{N}]*|(?:select|choose|pick|none)\b.*|.*(?:선택|고르).*|없음)$/iu;
export function realOption(action: ActionSpec): boolean {
    return !action.disabled && !placeholder.test(plain(action.option ?? ''));
}
function completed(actions: readonly ActionSpec[]): boolean {
    if (actions.some((action) => action.kind === 'select'))
        return actions.some((action) => action.selected === true && realOption(action));
    return actions.every((action) => action.filled === true && action.invalid !== true);
}
function fieldsOf(actions: readonly ActionSpec[]): readonly Field[] {
    const groups = new Map<string, ActionSpec[]>();
    for (const action of actions) {
        if (action.kind !== 'fill' && action.kind !== 'select') continue;
        const separate = action.kind === 'fill' ? action.id : null;
        const key = JSON.stringify([action.context, action.role, action.name, separate]);
        groups.set(key, [...(groups.get(key) ?? []), action]);
    }
    return [...groups.values()].map((group) => ({
        name: group[0]?.name ?? '',
        actions: group,
        required: group.some(({ constraints = [] }) =>
            constraints.some((rule) => /^required\b/u.test(rule))
        ),
        complete: completed(group),
    }));
}
const opener = /^[^\p{L}\p{N}]*(?:new|새|새로운|신규)(?:$|[^\p{L}])/iu;
function submitsOf(key: string, actions: readonly ActionSpec[]): readonly ActionSpec[] {
    const clicks = actions.filter((action) => action.kind === 'click');
    const declared = clicks.filter((action) => action.submit === true);
    if (declared.length > 0) return declared;
    // Many applications save through a plain button that is not a submit control.
    const likely = clicks.filter(
        (action) => !isToggle(action) && ['create', 'update'].includes(expectedEffect(action))
    );
    if (/(?:^| \/ )(?:form|(?:alert)?dialog)\b/iu.test(key)) return likely;
    // Without an enclosing form, a page button may have nothing to do with a field nearby.
    const beside = likely.filter((action) => !opener.test(action.name));
    const typed = actions.some((action) => action.kind === 'fill' && !lookup.test(action.name));
    return typed && beside.length === 1 ? beside : [];
}
/** Fields and the controls that submit them. Groups without either are left out. */
export function formsOf(state: UIState): readonly FormGroup[] {
    const groups = new Map<string, ActionSpec[]>();
    for (const action of state.observation.actions) {
        const key = groupKey(action.context);
        groups.set(key, [...(groups.get(key) ?? []), action]);
    }
    return [...groups]
        .map(([key, actions]) => ({
            key,
            fields: fieldsOf(actions),
            submits: submitsOf(key, actions),
        }))
        .filter((group) => group.fields.length > 0);
}

/** States of one session role. A state without a role belongs to the scope role. */
export function statesFor(role: string, states: readonly UIState[]): readonly UIState[] {
    const own = states.filter((state) => state.role === role);
    return own.length > 0 ? own : states.filter((state) => state.role === undefined);
}
export function walled(state: UIState): boolean {
    const kind = state.observation.access?.kind;
    return kind === 'login-required' || kind === 'mfa-required' || kind === 'forbidden';
}
