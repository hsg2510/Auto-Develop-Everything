import type { ReportView, VisualFinding } from '@ade/contracts';
import { drawnFindings, type DrawnFinding } from '@ade/scenarios';

function reasonFor(view: ReportView, actionId: string): string | null {
    const failed = view.attempts.findLast(
        (a) => a.actionId === actionId && a.status !== 'Observed' && a.reason !== null
    );
    const waiting = view.pending.find((entry) => entry.actionId === actionId);
    return failed?.reason ?? waiting?.reason ?? null;
}
function describe(
    view: ReportView,
    { action, status, effects, attemptIds, evidenceIds }: DrawnFinding,
    featureId: string | null
): VisualFinding | undefined {
    const { visual } = action;
    const state = view.states.find((s) => s.observation.actions.some(({ id }) => id === action.id));
    const surface = state?.observation.surfaces?.find(({ id }) => id === visual?.surface);
    if (!state || !visual || !surface) return undefined;
    return {
        actionId: action.id,
        featureId,
        stateId: state.id,
        surface: surface.name,
        technique: surface.technique,
        name: action.name,
        kind: visual.kind,
        area: visual.area,
        tone: visual.tone,
        status,
        effects,
        reason: status === 'Candidate' ? reasonFor(view, action.id) : null,
        attemptIds,
        evidenceIds: evidenceIds.length > 0 ? evidenceIds : state.evidenceIds,
    };
}
/** Drawn shapes with what using them has shown. */
export function visuals(
    view: ReportView,
    owners: ReadonlyMap<string, string>
): readonly VisualFinding[] {
    return drawnFindings(view.states, view.transitions).flatMap(
        (finding) => describe(view, finding, owners.get(finding.action.id) ?? null) ?? []
    );
}
