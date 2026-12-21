import type { ScenarioRecord, Transition, UIState } from '@ade/contracts';

function observedPath(source: UIState, edge: Transition, goal: string): ScenarioRecord {
    return {
        id: edge.id,
        goal,
        preconditions: [source.template, ...source.observation.dialogs],
        actionIds: [...source.path, edge.actionId],
        stateId: edge.to,
        effect: edge.effect,
    };
}

/** Preserve branches and differing outcomes, but count identical replays only once. */
export function scenarios(
    states: readonly UIState[],
    transitions: readonly Transition[]
): readonly ScenarioRecord[] {
    const byId = new Map(states.map((state) => [state.id, state]));
    const paths = new Map<string, ScenarioRecord>();
    for (const edge of transitions) {
        const source = byId.get(edge.from);
        const destination = byId.get(edge.to);
        const action = source?.observation.actions.find((item) => item.id === edge.actionId);
        if (!source || !destination || !action) throw new Error('Incomplete scenario path');
        if (
            !destination.observation.stable ||
            edge.effect.trim() === '' ||
            edge.evidenceIds.length === 0
        )
            continue;
        const path = observedPath(source, edge, action.name || action.role);
        const key = JSON.stringify([path.actionIds, path.stateId, path.effect]);
        if (!paths.has(key)) paths.set(key, path);
    }
    return [...paths.values()];
}
