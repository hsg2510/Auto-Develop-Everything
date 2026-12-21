import { createHash } from 'node:crypto';
import type { Observation, Scope, UIState, ActionSpec } from '@ade/contracts';

export function templateOf(url: string): string {
    const { pathname, hash } = new URL(url);
    return (pathname + hash)
        .replaceAll(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/giu, ':uuid')
        .replaceAll(/(\/[\w-]+s\/)\d+(?=\/|$)/gu, '$1:id');
}
function actionKey(a: ActionSpec): string {
    return JSON.stringify([
        a.id,
        a.disabled,
        a.ambiguous,
        a.sensitive,
        a.checked,
        a.expanded,
        a.selected,
        a.filled,
        a.constraints,
    ]);
}
export class StateIndex {
    readonly #forms = new Map<string, string>();
    readonly #states = new Map<string, UIState>();
    constructor(private readonly scope: Scope) {}
    identify(o: Observation): string {
        const template = templateOf(o.url);
        const form = JSON.stringify([
            1,
            this.scope.serviceId,
            this.scope.environment,
            this.scope.role,
            template,
            o.dialogs,
            o.actions.map((a) => actionKey(a)).toSorted(),
            o.stable,
        ]);
        const id = 's-' + createHash('sha256').update(form).digest('hex').slice(0, 24);
        const prior = this.#forms.get(id);
        if (prior !== undefined && prior !== form) throw new Error('state fingerprint conflict');
        this.#forms.set(id, form);
        return id;
    }
    get(id: string): UIState | undefined {
        return this.#states.get(id);
    }
    all(): readonly UIState[] {
        return [...this.#states.values()];
    }
    capture(o: Observation, path: readonly string[], evidenceIds: readonly string[]): UIState {
        const id = this.identify(o);
        const previous = this.get(id);
        const state = {
            id,
            template: templateOf(o.url),
            instances: [...new Set([...(previous?.instances ?? []), o.url])],
            observation: o,
            path: [...path],
            evidenceIds: [...evidenceIds],
        };
        const best =
            previous !== undefined && previous.path.length <= path.length
                ? { ...previous, instances: state.instances }
                : state;
        this.#states.set(id, best);
        return state;
    }
}
function available(o: Observation): Map<string, string> {
    return new Map(o.actions.filter((a) => !a.disabled).map((a) => [a.id, a.name]));
}
export function difference(before: Observation, after: Observation): string {
    const a = available(before),
        b = available(after);
    const changes: string[] = [];
    if (before.url !== after.url) changes.push('이동 ' + after.url);
    for (const [id, name] of b) if (!a.has(id)) changes.push('+ ' + name);
    for (const [id, name] of a) if (!b.has(id)) changes.push('− ' + name);
    if (before.dialogs.join(',') !== after.dialogs.join(','))
        changes.push('대화상자 ' + (after.dialogs.join(',') || '닫힘'));
    if (
        changes.length === 0 &&
        before.actions
            .map((a) => actionKey(a))
            .toSorted()
            .join(',') !==
            after.actions
                .map((a) => actionKey(a))
                .toSorted()
                .join(',')
    )
        changes.push('컨트롤 상태 변경');
    if (changes.length === 0 && after.summary !== before.summary)
        changes.push('화면 문구 변경 · ' + after.summary.slice(0, 250));
    return changes.join(' · ').slice(0, 1000);
}
