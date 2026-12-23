import { createHash } from 'node:crypto';
import type { ActionSpec, Appearance, Observation, Picture, Scope, UIState } from '@ade/contracts';

/** Raise when the canonical form changes. Saved queues refer to these identities. */
export const FINGERPRINT_VERSION = 1;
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
        ...(a.invalid === true ? ['invalid'] : []),
    ]);
}
interface Look {
    readonly appearance?: Appearance | undefined;
    readonly picture?: Picture | undefined;
}
export class StateIndex {
    readonly #forms = new Map<string, string>();
    readonly #states = new Map<string, UIState>();
    constructor(private readonly scope: Scope) {}
    identify(o: Observation, role = this.scope.role): string {
        const template = templateOf(o.url);
        const form = JSON.stringify([
            1,
            this.scope.serviceId,
            this.scope.environment,
            role,
            template,
            o.dialogs,
            o.actions.map((a) => actionKey(a)).toSorted(),
            o.stable,
            ...(o.access === undefined ? [] : [o.access.kind]),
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
    capture(
        o: Observation,
        path: readonly string[],
        evidenceIds: readonly string[],
        role = this.scope.role
    ): UIState {
        const state = this.describe(o, path, evidenceIds, role);
        const { id } = state;
        const previous = this.get(id);
        // Features refer to the evidence of the first visit. A shorter way changes only the path.
        const shorter = previous === undefined || previous.path.length > path.length;
        const best = shorter ? state.path : previous.path;
        this.#states.set(id, { ...(previous ?? state), instances: state.instances, path: best });
        return state;
    }
    /** Adds how the screen looks, which was recorded once when it was new. */
    dress(id: string, { appearance, picture }: Look): void {
        const state = this.#states.get(id);
        if (!state) return;
        this.#states.set(id, {
            ...state,
            ...(appearance === undefined ? {} : { appearance }),
            ...(picture === undefined ? {} : { picture }),
        });
    }
    /** Whether a screen like this one was measured before. */
    measured({ template, observation: { dialogs } }: UIState): boolean {
        return this.all().some(
            (known) =>
                known.appearance !== undefined &&
                known.template === template &&
                known.observation.dialogs.join('|') === dialogs.join('|')
        );
    }
    /** The state as it would be captured, without registering it. */
    describe(
        o: Observation,
        path: readonly string[],
        evidenceIds: readonly string[],
        role: string
    ): UIState {
        const id = this.identify(o, role);
        return {
            id,
            template: templateOf(o.url),
            instances: [...new Set([...(this.get(id)?.instances ?? []), o.url])],
            observation: o,
            path: [...path],
            evidenceIds: [...evidenceIds],
            ...(role === this.scope.role ? {} : { role }),
        };
    }
    /** Recomputes each identity, so a queue never resumes against another fingerprint format. */
    restore(states: readonly UIState[]): void {
        if (this.#states.size > 0) throw new Error('State index is already in use');
        for (const state of states) {
            if (this.identify(state.observation, state.role) !== state.id)
                throw new Error('Incompatible state fingerprint');
            this.#states.set(state.id, state);
        }
    }
}
function available(o: Observation): Map<string, string> {
    return new Map(o.actions.filter((a) => !a.disabled).map((a) => [a.id, a.name]));
}
/** Canvases that show something else now. A picture that also changes by itself is compared by its shapes. */
function redrawn(before: Observation, after: Observation): readonly string[] {
    const pictures = new Map((before.surfaces ?? []).map(({ id, picture }) => [id, picture]));
    return (after.surfaces ?? [])
        .filter(({ id, picture }) => pictures.has(id) && pictures.get(id) !== picture)
        .map(({ name }) => '그림 변화 · ' + name);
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
    if (changes.length === 0) changes.push(...redrawn(before, after));
    return changes.join(' · ').slice(0, 1000);
}
