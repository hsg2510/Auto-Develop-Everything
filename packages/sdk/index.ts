import type { ExploreRequest, Format, Receipt, RunEvent } from '@ade/contracts';
import type { StartExploration, BuildReport, RunStore } from '@ade/ports';
export type { ExploreRequest, Format, Receipt, RunEvent } from '@ade/contracts';

export class FeatureMapAgentFacade {
    constructor(
        private readonly start: StartExploration,
        private readonly reports: BuildReport,
        private readonly store: RunStore
    ) {}
    explore(request: ExploreRequest, signal?: AbortSignal): Promise<Receipt> {
        return this.start.execute(request, signal);
    }
    report(
        serviceId: string,
        runId: string,
        formats: readonly Format[] = ['html', 'json']
    ): Promise<Receipt> {
        return this.reports.execute(serviceId, runId, formats);
    }
    events(serviceId: string, runId: string): readonly RunEvent[] {
        return this.store.events(serviceId, runId);
    }
    close(): void {
        this.store.close();
    }
}
