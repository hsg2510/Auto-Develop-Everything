import { catalogSchema, type Evidence, type ReportView, type SourceCatalog } from '@ade/contracts';
import { deriveInsight } from '@ade/insight';
import type { ArtifactStore, RunRef, RunStore } from '@ade/ports';
import { deriveSource } from '@ade/source';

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
export interface StoredSource {
    readonly evidence: Evidence;
    // Null when the file is gone, damaged or written by another version.
    readonly catalog: SourceCatalog | null;
}
/** What the project said when the run was started. The project itself is not read again. */
export async function sourceOf(
    { evidence }: Pick<ReportView, 'evidence'>,
    files: ArtifactStore
): Promise<StoredSource | undefined> {
    const found = evidence.find(({ kind }) => kind === 'source');
    if (!found) return undefined;
    const data = await files.read(found);
    if (!data) return { evidence: found, catalog: null };
    try {
        const catalog = catalogSchema.parse(JSON.parse(new TextDecoder().decode(data)));
        return { evidence: found, catalog };
    } catch {
        return { evidence: found, catalog: null };
    }
}
/** Adds what the records add up to. It is worked out anew, so the stored run stays as it is. */
export async function withFindings(view: ReportView, files: ArtifactStore): Promise<ReportView> {
    const shown = { ...view, attempts: attributed(view), insight: deriveInsight(view) };
    const source = await sourceOf(view, files);
    if (!source?.catalog) return shown;
    return { ...shown, source: deriveSource(shown, source.catalog, source.evidence.id) };
}
/** An interrupted run may have attempts that no commit has settled yet. */
export function readRun(store: RunStore, { serviceId, runId }: RunRef): ReportView {
    const view = store.load(serviceId, runId);
    if (!view.autonomy || view.run.stopReason !== null) return view;
    const { unsettled } = store.history({ serviceId, runId });
    return { ...view, attempts: [...view.attempts, ...unsettled] };
}
