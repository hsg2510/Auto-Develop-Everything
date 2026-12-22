import type { ReportView } from '@ade/contracts';
import { deriveInsight } from '@ade/insight';
import type { RunRef, RunStore } from '@ade/ports';

/** The text that identifies the account can be a person's name. Only a resumed run needs it. */
export function withoutAccountLabel(view: ReportView): ReportView {
    const { autonomy } = view;
    if (!autonomy?.login) return view;
    const { role, account, policy } = autonomy.login;
    return { ...view, autonomy: { ...autonomy, login: { role, account, policy } } };
}
/**
 * A drawn shape becomes a feature once it proved to be a control. The attempts that proved it were
 * made before, so the stored ones name no feature. Its claims name them.
 */
function attributed({ features, attempts }: ReportView): ReportView['attempts'] {
    const owners = new Map(
        features.flatMap(({ id, claims }) => claims.map(({ attemptId }) => [attemptId, id]))
    );
    return attempts.map((attempt) => {
        const { featureId } = attempt;
        return { ...attempt, featureId: featureId ?? owners.get(attempt.id) ?? null };
    });
}
/** Adds what the records add up to. It is worked out anew, so the stored run stays as it is. */
export function withInsight(view: ReportView): ReportView {
    return { ...view, attempts: attributed(view), insight: deriveInsight(view) };
}
/** An interrupted run may have attempts that no commit has settled yet. */
export function readRun(store: RunStore, { serviceId, runId }: RunRef): ReportView {
    const view = store.load(serviceId, runId);
    if (!view.autonomy || view.run.stopReason !== null) return view;
    const { unsettled } = store.history({ serviceId, runId });
    return { ...view, attempts: [...view.attempts, ...unsettled] };
}
