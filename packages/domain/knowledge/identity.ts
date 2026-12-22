import { createHash } from 'node:crypto';
import type { ActionSpec, UIState } from '@ade/contracts';
import { addressesRecord, recordPlace, type RecordPlace } from './records.js';

export interface Control {
    readonly key: string;
    readonly target: string;
    /** Decides the feature ID when this control is the first one with its target. */
    readonly origin: string;
    /** Equals the context of the action, except that labels of records are left out. */
    readonly context: string;
    readonly action: ActionSpec;
    readonly operations: readonly ActionSpec[];
}
/** Operations on one visible control. `key` is shared by the same control of other records. */
interface Group {
    readonly key: string;
    readonly place: RecordPlace | undefined;
    readonly operations: ActionSpec[];
}

// Controls in the frame around the content, such as a logout button, repeat on every page.
const frame = /^(?:header|footer|banner|contentinfo|nav|navigation)(?: |$)/iu;

export function sha256(...parts: readonly string[]): string {
    const hash = createHash('sha256');
    for (const part of parts) hash.update(part);
    return hash.digest('hex');
}
/** What a feature says about itself before anything was observed. */
export function describe({ action, context }: Pick<Control, 'action' | 'context'>): string {
    const name = action.name || action.role || action.kind;
    return [context, name, action.role].filter(Boolean).join(' · ').slice(0, 4096);
}
/** Controls of the frame with the same description are one feature on all pages. */
export function frameTarget(description: string): string {
    return JSON.stringify(['frame', description]);
}
/** Whether a control sits in the frame that every page repeats around its content. */
export function framed(context: string): boolean {
    return frame.test(context);
}
function contextualId(
    state: UIState,
    action: ActionSpec,
    context: string,
    href: string | undefined
): string {
    const page = action.role === 'link' && href !== undefined ? href : state.template;
    return JSON.stringify([page, context, action.role, action.name, href]);
}

function destination(action: ActionSpec, key: string): string {
    // Two read-only links can reach the same page from separate menus.
    if (
        action.role === 'link' &&
        action.href !== undefined &&
        !action.sensitive &&
        action.submit !== true &&
        /^https?:\/\//u.test(action.href) &&
        !action.href.includes('/_')
    )
        return JSON.stringify(['link', action.href, action.name]);
    return key;
}

function primary(action: ActionSpec): boolean {
    return action.kind === 'click' || action.kind === 'fill';
}

// Action IDs differ between records. The position among equal controls of a row does not.
function ordinal(operations: readonly ActionSpec[], action: ActionSpec): string {
    const equal = operations.filter((o) => o.kind === action.kind && o.key === action.key);
    return [action.kind, action.key ?? '', String(equal.indexOf(action))].join(':');
}

function targetOf(action: ActionSpec, place: RecordPlace | undefined, identity: string): string {
    const context = place?.context ?? action.context;
    if (action.href === undefined && framed(context))
        return frameTarget(describe({ action, context }));
    return addressesRecord(action, place) ? identity : destination(action, identity);
}

function identify({ key, place, operations }: Group): Control[] {
    const main = operations.filter((a) => primary(a));
    // When several primary controls have the same label, a shortcut cannot be
    // attributed to any one of them solely by position. Unnamed rows are the exception:
    // their equal controls are taken as one control repeated per record.
    const split = main.length > 1 && place?.label !== '';
    const anchors = split ? operations : [main[0] ?? operations[0]];
    return anchors.flatMap((action) => {
        if (!action) return [];
        const own = place === undefined ? action.id : ordinal(operations, action);
        const identity = primary(action) || split ? JSON.stringify([key, own]) : key;
        // Equal controls side by side differ only by position, which another page can change.
        const apart = split && action.href === undefined;
        const target = apart ? identity : targetOf(action, place, identity);
        return [
            {
                key: identity,
                target,
                // Frame controls keep the ID they had when every page counted separately.
                origin: action.href === undefined ? identity : target,
                context: place?.context ?? action.context,
                action,
                operations: split ? [action] : operations,
            },
        ];
    });
}

function formWorkflow(group: readonly Control[]): readonly Control[] {
    const submits = group.filter(({ action }) => action.kind === 'click' && action.submit === true);
    const [submit] = submits;
    if (!submit || submits.length !== 1 || submit.action.ambiguous) return group;
    const fields = group.filter(({ action }) => action.kind === 'fill' || action.kind === 'select');
    if (fields.length === 0) return group;
    const steps = fields.flatMap((field) => field.operations);
    return [
        { ...submit, operations: [...steps, ...submit.operations] },
        ...group.filter((item) => item !== submit && !fields.includes(item)),
    ];
}

function workflows(items: readonly Control[]): readonly Control[] {
    const forms = new Map<string, Control[]>();
    const other: Control[] = [];
    for (const item of items) {
        const parts = item.action.context.split(' / ');
        const index = parts.findLastIndex((part) => /^form(?: |$)/iu.test(part));
        if (index === -1) {
            other.push(item);
            continue;
        }
        const key = parts.slice(0, index + 1).join(' / ');
        const group = forms.get(key) ?? [];
        group.push(item);
        forms.set(key, group);
    }
    return [...other, ...[...forms.values()].flatMap((group) => formWorkflow(group))];
}

export function supportingAction(action: ActionSpec): boolean {
    return action.kind === 'scroll' || (action.kind === 'press' && action.key === 'Escape');
}

export function controls(state: UIState): readonly Control[] {
    const groups = new Map<string, Group>();
    for (const action of state.observation.actions) {
        if (supportingAction(action)) continue;
        const place = recordPlace(action.context);
        const href = addressesRecord(action, place) ? undefined : action.href;
        const visible = contextualId(state, action, action.context, href);
        const key = place ? contextualId(state, action, place.context, href) : visible;
        const group = groups.get(visible) ?? { key, place, operations: [] };
        group.operations.push(action);
        groups.set(visible, group);
    }
    return workflows([...groups.values()].flatMap((group) => identify(group)));
}

/** Features of this kind are guesses until using them has shown a result. */
export const DRAWN = '그림 조작';
export function category(action: ActionSpec): string {
    if (action.visual) return DRAWN;
    if (/search|filter|find|sort|검색|조회|정렬|필터/iu.test(action.name)) return '검색과 필터';
    if (/delete|remove|erase|삭제|제거/iu.test(action.name)) return '삭제';
    if (/save|submit|add|create|edit|저장|생성|등록|추가|수정/iu.test(action.name))
        return '작성과 수정';
    if (action.kind === 'fill') return '입력';
    if (action.kind === 'select' || action.checked !== undefined) return '선택';
    if (action.role === 'link' || action.role === 'tab') return '탐색';
    if (action.expanded !== undefined || action.kind === 'hover') return '메뉴';
    return '화면 조작';
}
