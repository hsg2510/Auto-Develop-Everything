import type { ActionSpec, Transition, UIState } from '@ade/contracts';
import { isSetting } from './settings.js';

export interface WayStep {
    readonly state: UIState;
    readonly action: ActionSpec;
}
/** A screen with the shortest way there. */
export interface Place {
    readonly state: UIState;
    readonly steps: readonly WayStep[];
}
/** The closest screen that offers a control. */
export interface Offer {
    readonly place: Place;
    readonly action: ActionSpec;
}
type Edges = ReadonlyMap<string, ReadonlyMap<string, string>>;

function edgesOf(transitions: readonly Transition[]): Edges {
    const found = new Map<string, Map<string, string>>();
    for (const { from, to, actionId } of transitions) {
        if (from === to) continue;
        const known = found.get(from) ?? new Map<string, string>();
        if (!known.has(actionId)) known.set(actionId, to);
        found.set(from, known);
    }
    return found;
}
/** Shortest way to every screen of one role, in the order of distance. */
export function placesOf(
    states: readonly UIState[],
    transitions: readonly Transition[]
): readonly Place[] {
    const byId = new Map(states.map((state) => [state.id, state]));
    const edges = edgesOf(transitions);
    const places = states
        .filter(({ path }) => path.length === 0)
        .map((state): Place => ({ state, steps: [] }));
    const reached = new Set(places.map(({ state }) => state.id));
    for (const { state, steps } of places)
        for (const [actionId, to] of edges.get(state.id) ?? []) {
            const target = byId.get(to);
            const action = state.observation.actions.find(({ id }) => id === actionId);
            if (!target || !action || reached.has(to)) continue;
            reached.add(to);
            places.push({ state: target, steps: [...steps, { state, action }] });
        }
    return places;
}
export function offersOf(places: readonly Place[]): ReadonlyMap<string, Offer> {
    const nearest = new Map<string, Offer>();
    for (const place of places)
        for (const action of place.state.observation.actions)
            if (!action.disabled && !nearest.has(action.id))
                nearest.set(action.id, { place, action });
    return nearest;
}

export interface Detour {
    readonly start: UIState;
    /** What is left of the way without one of its steps. */
    readonly actions: readonly ActionSpec[];
    /** A control that the whole way led to first. */
    readonly target: ActionSpec;
}
/**
 * Steps on the shortest known ways that may be unnecessary, because the screen before them already
 * offers the next one. Which settings are needed is found out by the experiments on conditions.
 */
export function detours(
    states: readonly UIState[],
    transitions: readonly Transition[]
): readonly Detour[] {
    const edges = edgesOf(transitions);
    const targets = new Map<Place, ActionSpec>();
    for (const { place, action } of offersOf(placesOf(states, transitions)).values())
        if (!targets.has(place)) targets.set(place, action);
    return [...targets].flatMap(([{ steps }, target]) =>
        steps.flatMap(({ state: start, action }, index): Detour[] => {
            const actions = steps.slice(index + 1).map((step) => step.action);
            const [next] = actions;
            const offered = start.observation.actions.find(({ id }) => id === next?.id);
            if (!next || offered?.disabled !== false || isSetting(action)) return [];
            return edges.get(start.id)?.has(next.id) === true ? [] : [{ start, actions, target }];
        })
    );
}
