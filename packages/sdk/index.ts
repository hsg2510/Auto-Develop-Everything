import type {
    Decision,
    ExploreRequest,
    Format,
    Receipt,
    ResumeRequest,
    RunEvent,
    RunSummary,
} from '@ade/contracts';
import type {
    BuildReport,
    ListRequests,
    ResolveRequest,
    ResumeExploration,
    RunStore,
    StartExploration,
    StopExploration,
} from '@ade/ports';
export type {
    Decision,
    ExploreRequest,
    Format,
    InterventionRecord,
    LoginPlan,
    Receipt,
    ResumeRequest,
    RunEvent,
    RunSummary,
} from '@ade/contracts';

export interface RunCommands {
    readonly resume: ResumeExploration;
    readonly stop: StopExploration;
    readonly requests: ListRequests;
    readonly resolve: ResolveRequest;
}
/** Stable entry point for programs. Every call maps to one use case. */
export class FeatureMapAgentFacade {
    constructor(
        private readonly start: StartExploration,
        private readonly reports: BuildReport,
        private readonly store: RunStore,
        private readonly runs: RunCommands,
        private readonly release: () => Promise<void> = () => Promise.resolve()
    ) {}
    explore(request: ExploreRequest, signal?: AbortSignal): Promise<Receipt> {
        return this.start.execute(request, signal);
    }
    /** Continues a paused, waiting or interrupted run from its last stored step. */
    resume(request: ResumeRequest, signal?: AbortSignal): Promise<Receipt> {
        return this.runs.resume.execute(request, signal);
    }
    pause(runId: string, signal?: AbortSignal): Promise<RunSummary> {
        return this.runs.stop.execute(runId, 'pause', signal);
    }
    cancel(runId: string, signal?: AbortSignal): Promise<RunSummary> {
        return this.runs.stop.execute(runId, 'cancel', signal);
    }
    requests(runId: string): RunSummary {
        return this.runs.requests.execute(runId);
    }
    /** The decision starts a check. Only a verified condition resolves the request. */
    resolve(requestId: string, decision: Decision, signal?: AbortSignal): Promise<RunSummary> {
        return this.runs.resolve.execute(requestId, decision, signal);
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
        // The shared browser belongs to this process and ends with it at the latest.
        this.release().catch(() => null);
    }
}
