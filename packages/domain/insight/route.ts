import type {
    ActionSpec,
    FeatureRecord,
    ReportView,
    Route,
    Transition,
    UIState,
} from '@ade/contracts';
import { offersOf, placesOf, type Offer } from '@ade/scenarios';

const reading = new Set(['read', 'ui', 'input', 'unknown']);

function nameOf(action: ActionSpec): string {
    const name = action.name || action.role;
    return action.option === undefined ? name : name + ': ' + action.option;
}
/** Observed steps that change nothing on the service. */
function harmless(view: ReportView): readonly Transition[] {
    const ids = new Set(
        view.attempts
            .filter((a) => a.status === 'Observed' && (reading.has(a.effect) || a.local === true))
            .map(({ id }) => id)
    );
    return view.transitions.filter(({ attemptId }) => ids.has(attemptId));
}
function key(ids: readonly string[]): string {
    return ids.join(' ');
}

/** Steps of the first way that led to using the feature. Seeing it disabled is not enough. */
function discovery(
    { actionIds, paths }: FeatureRecord,
    states: readonly UIState[]
): number | undefined {
    const own = new Set(actionIds);
    const lengths = paths.flatMap((path) => {
        if (own.has(path.at(-1) ?? '')) return [path.length];
        const shown = states
            .filter((state) => key(state.path) === key(path))
            .flatMap(({ observation }) => observation.actions.filter(({ id }) => own.has(id)));
        const locked = shown.length > 0 && shown.every(({ disabled }) => disabled);
        return locked ? [] : [path.length + 1];
    });
    return lengths[0];
}
function routeTo(
    feature: FeatureRecord,
    role: string,
    states: readonly UIState[],
    nearest: ReadonlyMap<string, Offer>
): Route | undefined {
    const [best] = feature.actionIds
        .flatMap((id) => nearest.get(id) ?? [])
        .toSorted((a, b) => a.place.steps.length - b.place.steps.length);
    if (!best || feature.paths.length === 0) return undefined;
    const { place, action } = best;
    const steps = [...place.steps, { state: place.state, action }].map((step) => ({
        stateId: step.state.id,
        actionId: step.action.id,
        name: nameOf(step.action),
    }));
    const way = steps.map(({ actionId }) => actionId);
    const walked = new Set(feature.paths.map((path) => key(path)));
    return {
        featureId: feature.id,
        role,
        steps,
        discovered: discovery(feature, states) ?? steps.length,
        walked: walked.has(key(way)) || walked.has(key(way.slice(0, -1))),
    };
}

/**
 * The shortest way to use each feature. It joins observed steps, so the result says whether the
 * run went exactly this way or whether it is put together from several.
 */
export function routes(view: ReportView): readonly Route[] {
    const transitions = harmless(view);
    const roles = [...new Set(view.states.map((state) => state.role ?? view.scope.role))];
    return roles.flatMap((role) => {
        const own = view.states.filter((state) => (state.role ?? view.scope.role) === role);
        const nearest = offersOf(placesOf(own, transitions));
        return view.features.flatMap((feature) => routeTo(feature, role, own, nearest) ?? []);
    });
}
