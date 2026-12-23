import { z } from 'zod';
import type { Format, Receipt, ReportView } from '@ade/contracts';
import type { ArtifactStore, BuildReport, ReportRenderer, RunStore } from '@ade/ports';
import { readRun, withFindings, withoutAccountLabel } from './reader.js';

const formatsSchema = z
    .array(z.enum(['html', 'json']))
    .min(1)
    .max(2);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/u);
export class BuildReportHandler implements BuildReport {
    constructor(
        private readonly store: RunStore,
        private readonly files: ArtifactStore,
        private readonly renderer: ReportRenderer
    ) {}
    async execute(serviceId: string, runId: string, formats: readonly Format[]): Promise<Receipt> {
        const selected = formatsSchema.parse(formats);
        const ref = { serviceId: id.parse(serviceId), runId: id.parse(runId) };
        const view = readRun(this.store, ref);
        const evidence = [];
        for (const item of view.evidence) evidence.push(await this.files.check(item));
        const shown = await withFindings(withoutAccountLabel({ ...view, evidence }), this.files);
        const captures = await this.#captures(shown, selected);
        const bundle = this.renderer.render(shown, [...new Set(selected)], captures);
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
    /** One capture for every state. A report that is sent to somebody has to show them alone. */
    async #captures(
        { states, evidence }: ReportView,
        formats: readonly Format[]
    ): Promise<ReadonlyMap<string, Uint8Array>> {
        const captures = new Map<string, Uint8Array>();
        if (!formats.includes('html')) return captures;
        const shots = new Map(
            evidence.filter(({ kind }) => kind === 'screenshot').map((item) => [item.id, item])
        );
        for (const { picture, evidenceIds } of states) {
            const id = picture?.evidenceId ?? evidenceIds.find((key) => shots.has(key));
            const shot = id === undefined ? undefined : shots.get(id);
            const data = shot && (await this.files.read(shot));
            if (shot && data) captures.set(shot.id, data);
        }
        return captures;
    }
}
