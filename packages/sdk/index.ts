import type {
    Comparison,
    Decision,
    ExploreRequest,
    Format,
    Receipt,
    ReportView,
    ResumeRequest,
    RunCard,
    RunDetail,
    RunEvent,
    RunSummary,
} from '@ade/contracts';
import type {
    BrowseRuns,
    BuildReport,
    Launched,
    ListRequests,
    ResolveRequest,
    ResumeExploration,
    RunStore,
    StartExploration,
    StopExploration,
    StoredEvidence,
} from '@ade/ports';
export type { Launched, StoredEvidence } from '@ade/ports';
export type {
    Comparison,
    Decision,
    ExploreRequest,
    Format,
    InterventionRecord,
    LoginPlan,
    Receipt,
    ResumeRequest,
    RunCard,
    RunDetail,
    RunEvent,
    RunSummary,
    StructuredRequest,
} from '@ade/contracts';

export interface RunCommands {
    readonly resume: ResumeExploration;
    readonly stop: StopExploration;
    readonly requests: ListRequests;
    readonly resolve: ResolveRequest;
    readonly browse: BrowseRuns;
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
    /** Returns once the run has stored its first step and keeps exploring in the background. */
    launch(request: ExploreRequest, signal?: AbortSignal): Promise<Launched> {
        return this.start.launch(request, signal);
    }
    relaunch(request: ResumeRequest, signal?: AbortSignal): Promise<Launched> {
        return this.runs.resume.launch(request, signal);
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
    /** Stored runs, newest first. */
    list(): readonly RunCard[] {
        return this.runs.browse.list();
    }
    detail(runId: string): RunDetail {
        return this.runs.browse.detail(runId);
    }
    view(serviceId: string, runId: string): Promise<ReportView> {
        return this.runs.browse.view({ serviceId, runId });
    }
    /** What a later run of the same service saw differently. */
    compare(serviceId: string, headRunId: string, baseRunId?: string): Comparison {
        return this.runs.browse.compare(serviceId, headRunId, baseRunId);
    }
    evidence(
        serviceId: string,
        runId: string,
        evidenceId: string
    ): Promise<StoredEvidence | undefined> {
        return this.runs.browse.evidence({ serviceId, runId }, evidenceId);
    }
    events(serviceId: string, runId: string, after?: number): readonly RunEvent[] {
        return this.store.events(serviceId, runId, after);
    }
    close(): void {
        this.store.close();
        // The shared browser belongs to this process and ends with it at the latest.
        this.release().catch(() => null);
    }
}
