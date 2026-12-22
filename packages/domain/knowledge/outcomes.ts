import type { ActionSpec, ReportView, UIState } from '@ade/contracts';

/** Where a control led. Described without data, so that two runs can agree on it. */
export interface Outcome {
    readonly featureId: string;
    /** Which of the operations of the feature was used, such as one field of a form. */
    readonly operation: string;
    readonly role: string;
    readonly from: string;
    readonly to: string;
    /** Screen that the control led to, for whoever wants to know what it showed. */
    readonly stateId: string;
}
const marker = /ade-[a-z]{6}-[a-z0-9]{1,6}/gu;

export function roleOf(state: UIState, view: Pick<ReportView, 'scope'>): string {
    return state.role ?? view.scope.role;
}
/** The page together with the dialogs that are open on it. */
export function placeOf({ template, observation }: UIState): string {
    const dialogs = observation.dialogs.map((name) => name.replaceAll(marker, 'ade-*'));
    return [template, ...dialogs].join(' · ');
}
// A row names its record, so only fields are told apart by their label.
function operationOf(action: ActionSpec | undefined): string {
    if (!action) return '';
    const { kind, key, name } = action;
    return [kind, key ?? '', kind === 'fill' || kind === 'select' ? name : ''].join(':');
}
interface Use {
    readonly featureId: string;
    readonly actionId: string;
    readonly role: string;
    readonly from: UIState;
    readonly to: UIState;
}
export function outcomeOf({ featureId, actionId, role, from, to }: Use): Outcome {
    const action = from.observation.actions.find(({ id }) => id === actionId);
    return {
        featureId,
        role,
        operation: operationOf(action),
        from: placeOf(from),
        to: placeOf(to),
        stateId: to.id,
    };
}
/** Every observed use of a feature. Deliberately invalid inputs say nothing about its result. */
export function outcomesOf(view: ReportView): readonly Outcome[] {
    const states = new Map(view.states.map((state) => [state.id, state]));
    const attempts = new Map(view.attempts.map((attempt) => [attempt.id, attempt]));
    return view.transitions.flatMap(({ attemptId, actionId, from: start, to: end }) => {
        const attempt = attempts.get(attemptId);
        const from = states.get(start);
        const to = states.get(end);
        const featureId = attempt?.featureId ?? null;
        if (!from || !to || featureId === null) return [];
        if ((attempt?.input?.partition ?? 'valid') !== 'valid') return [];
        return [outcomeOf({ featureId, actionId, from, to, role: roleOf(from, view) })];
    });
}
