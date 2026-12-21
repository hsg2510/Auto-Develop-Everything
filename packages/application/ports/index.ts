import type {
    ActionSpec,
    Analysis,
    Attempt,
    Effect,
    Evidence,
    Format,
    Observation,
    ReportFile,
    ReportView,
    RunEvent,
    Scope,
} from '@ade/contracts';

export interface Permit {
    readonly attemptId: string;
    readonly candidateId: string;
    readonly revision: string;
    readonly expiresAt: number;
    readonly effect: Effect;
}
export type DispatchResult =
    | { status: 'sent' }
    | { status: 'rejected' | 'unknown'; reason: string };
export interface ObservationPort {
    observe(): Promise<Observation>;
    screenshot(): Promise<Uint8Array | undefined>;
}
export interface ActionPort {
    dispatch(spec: ActionSpec, permit: Permit): Promise<DispatchResult>;
}
export interface BrowserPort extends ObservationPort, ActionPort {
    open(url: string, scope: Scope): Promise<void>;
    close(): Promise<void>;
}
export interface AnalysisInput {
    readonly serviceId: string;
    readonly stateId: string;
    readonly candidates: readonly Pick<ActionSpec, 'id' | 'name' | 'role' | 'context' | 'kind'>[];
    readonly knownFeatures: readonly { id: string; name: string }[];
    readonly changes: readonly string[];
}
export interface ModelProviderPort {
    propose(input: AnalysisInput, signal?: AbortSignal): Promise<Analysis>;
}
export interface UnitOfWork {
    commit(expectedRevision: number, view: ReportView, event: RunEvent): void;
}
export interface RunStore extends UnitOfWork {
    reserve(serviceId: string, runId: string, expectedRevision: number, attempt: Attempt): void;
    load(serviceId: string, runId: string): ReportView;
    events(serviceId: string, runId: string): readonly RunEvent[];
    close(): void;
}
export interface ArtifactStore {
    save(input: {
        serviceId: string;
        runId: string;
        kind: 'snapshot' | 'screenshot';
        data: Uint8Array;
        capturedAt: number;
    }): Promise<Evidence>;
    check(evidence: Evidence): Promise<Evidence>;
    publish(
        serviceId: string,
        runId: string,
        files: readonly ReportFile[]
    ): Promise<readonly string[]>;
}
export interface ReportRenderer {
    render(view: ReportView, formats: readonly Format[]): readonly ReportFile[];
}
export interface RunObserver {
    onEvent(event: RunEvent): Promise<void>;
}
export interface Clock {
    now(): number;
}

export interface StartExploration {
    execute(
        request: import('@ade/contracts').ExploreRequest,
        signal?: AbortSignal
    ): Promise<import('@ade/contracts').Receipt>;
}
export interface BuildReport {
    execute(
        serviceId: string,
        runId: string,
        formats: readonly Format[]
    ): Promise<import('@ade/contracts').Receipt>;
}
export interface TargetGuard {
    check(url: URL, allowLocal: boolean): Promise<void>;
}
