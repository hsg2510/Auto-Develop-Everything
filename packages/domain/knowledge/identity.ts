import type { ActionSpec, UIState } from '@ade/contracts';

export interface Control {
    readonly key: string;
    readonly target: string;
    readonly action: ActionSpec;
    readonly operations: readonly ActionSpec[];
}

function contextualId(state: UIState, action: ActionSpec): string {
    const page = action.role === 'link' && action.href !== undefined ? action.href : state.template;
    return JSON.stringify([page, action.context, action.role, action.name, action.href]);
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

function identify(key: string, operations: ActionSpec[]): Control[] {
    const main = operations.filter((a) => primary(a));
    // When several primary controls have the same label, a shortcut cannot be
    // attributed to any one of them solely by position.
    const anchors = main.length > 1 ? operations : [main[0] ?? operations[0]];
    return anchors.flatMap((action) => {
        if (!action) return [];
        const identity =
            primary(action) || main.length > 1 ? JSON.stringify([key, action.id]) : key;
        return [
            {
                key: identity,
                target: destination(action, identity),
                action,
                operations: main.length > 1 ? [action] : operations,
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
    const groups = new Map<string, ActionSpec[]>();
    for (const action of state.observation.actions) {
        if (supportingAction(action)) continue;
        const key = contextualId(state, action);
        const group = groups.get(key) ?? [];
        group.push(action);
        groups.set(key, group);
    }
    return workflows([...groups].flatMap(([key, operations]) => identify(key, operations)));
}

export function category(action: ActionSpec): string {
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
