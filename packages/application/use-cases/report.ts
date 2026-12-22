import { z } from 'zod';
import type { Format, Receipt, ReportView } from '@ade/contracts';
import type { ArtifactStore, BuildReport, ReportRenderer, RunStore } from '@ade/ports';

const formatsSchema = z
    .array(z.enum(['html', 'json']))
    .min(1)
    .max(2);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/u);
/** The text that identifies the account can be a person's name. Only a resumed run needs it. */
function withoutAccountLabel(view: ReportView): ReportView {
    const { autonomy } = view;
    if (!autonomy?.login) return view;
    const { role, account, policy } = autonomy.login;
    return { ...view, autonomy: { ...autonomy, login: { role, account, policy } } };
}
export class BuildReportHandler implements BuildReport {
    constructor(
        private readonly store: RunStore,
        private readonly files: ArtifactStore,
        private readonly renderer: ReportRenderer
    ) {}
    async execute(serviceId: string, runId: string, formats: readonly Format[]): Promise<Receipt> {
        const selected = formatsSchema.parse(formats);
        const view = this.#load(id.parse(serviceId), id.parse(runId));
        const evidence = [];
        for (const item of view.evidence) evidence.push(await this.files.check(item));
        const shown = withoutAccountLabel({ ...view, evidence });
        const bundle = this.renderer.render(shown, [...new Set(selected)]);
        const files = await this.files.publish(serviceId, runId, bundle);
        const { autonomy } = view;
        const open = autonomy?.interventions.filter(
            ({ status }) => status !== 'Resolved' && status !== 'Cancelled'
        );
        return {
            serviceId,
            runId,
            revision: view.revision,
            stopReason: view.run.stopReason,
            features: view.features.length,
            files,
            ...(autonomy ? { status: autonomy.status } : {}),
            ...(open ? { openRequests: open.length } : {}),
        };
    }
    /** An interrupted run may have attempts that no commit has settled yet. */
    #load(serviceId: string, runId: string): ReportView {
        const view = this.store.load(serviceId, runId);
        if (!view.autonomy || view.run.stopReason !== null) return view;
        const { unsettled } = this.store.history({ serviceId, runId });
        return { ...view, attempts: [...view.attempts, ...unsettled] };
    }
}
