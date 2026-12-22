import type {
    ActionSpec,
    AnalysisDraft,
    Attempt,
    Checkpoint,
    Decision,
    Effect,
    Evidence,
    ExploreRequest,
    Format,
    InputChoice,
    InterventionKind,
    Lease,
    LedgerEntry,
    LoginPlan,
    Observation,
    Receipt,
    ReportFile,
    ReportView,
    ResumeRequest,
    RunCommand,
    RunEvent,
    RunStatus,
    RunSummary,
    Scope,
    SessionRecord,
} from '@ade/contracts';

export interface Permit {
    readonly attemptId: string;
    readonly candidateId: string;
    readonly revision: string;
    readonly expiresAt: number;
    readonly effect: Effect;
    /** The network refuses every change, because nothing proves whose record it would hit. */
    readonly withoutWrite?: true;
    // Synthetic value for a fill. Without it the adapter uses its neutral sample.
    readonly input?: InputChoice;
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
/** Visible occurrences of a run marker. Form fields holding the marker do not count. */
export interface MarkerReading {
    readonly matches: number;
    // Region text around each match, cleaned like any other observation.
    readonly regions: readonly string[];
}
export interface ProbePort {
    locate(marker: string): Promise<MarkerReading>;
}
/** Opaque handle. Only the browser adapter can turn it into an authenticated context. */
export interface SessionRef {
    readonly id: string;
    readonly role: string;
}
export interface BrowserPort extends ObservationPort, ActionPort, ProbePort {
    // Always starts a fresh isolated context, authenticated only when a session is given.
    open(url: string, scope: Scope, session?: SessionRef): Promise<void>;
    close(): Promise<void>;
}

export interface SessionRequest {
    readonly scope: Scope;
    readonly login: LoginPlan;
    readonly loginUrl: string;
    // Address that answered with a login wall, reopened to prove the session works.
    readonly protectedUrl?: string;
    // True only when a user asked for the window. Autonomous runs never open one.
    readonly attended: boolean;
}
export type SessionOutcome =
    | { readonly status: 'valid'; readonly session: SessionRecord }
    | {
          readonly status: 'needs-user';
          readonly kind: Extract<InterventionKind, 'LoginRequired' | 'MfaRequired'>;
          readonly reason: string;
      }
    | { readonly status: 'unavailable'; readonly reason: string };
export interface SessionPort {
    // Tries a stored session first, then the permitted assisted methods.
    ensure(request: SessionRequest, signal: AbortSignal): Promise<SessionOutcome>;
    // Forgets a session that the service no longer accepts.
    discard(session: SessionRef, scope: Scope): Promise<void>;
}
/** Where an operator should act. Carries no credentials and no browser handle. */
export interface LoginWindow {
    readonly title: string;
    readonly origin: string;
    readonly purpose: string;
}
/** An operator that can act in the dedicated window, such as a desktop assistant. */
export interface LoginAssistPort {
    readonly name: 'skydive';
    available(signal: AbortSignal): Promise<boolean>;
    // The answer only ends the hand-over. It is never proof that the login succeeded.
    assist(window: LoginWindow, signal: AbortSignal): Promise<'returned' | 'declined' | 'failed'>;
}
/** Test account for an isolated sandbox. Values stay inside the browser adapter. */
export interface CredentialSource {
    read(
        scope: Scope,
        login: LoginPlan
    ): { readonly id: string; readonly secret: string } | undefined;
}
export interface AnalysisInput {
    readonly serviceId: string;
    readonly stateId: string;
    readonly candidates: readonly Pick<ActionSpec, 'id' | 'name' | 'role' | 'context' | 'kind'>[];
    /** The context decides whether a name may be sent. It is never sent itself. */
    readonly knownFeatures: readonly { id: string; name: string; context?: string | undefined }[];
    readonly changes: readonly string[];
    // Goal of the plan in progress, for scenario proposals and result interpretation.
    readonly goal?: string;
}
export interface ModelProviderPort {
    propose(input: AnalysisInput, signal?: AbortSignal): Promise<AnalysisDraft>;
}
/** Proof of run ownership. A process that lost the run holds an outdated epoch. */
export interface Fence {
    readonly ownerId: string;
    readonly epoch: number;
}
export interface RunRef {
    readonly serviceId: string;
    readonly runId: string;
}
/** Journal data stored in the same transaction as the read model. */
export interface CommitDetail {
    readonly entry: LedgerEntry;
    readonly fence: Fence;
    // Lease that produced the result. The store refuses it when the epoch is outdated.
    readonly lease?: Lease;
    readonly checkpoint?: Checkpoint;
}
export interface UnitOfWork {
    commit(
        expectedRevision: number,
        view: ReportView,
        event: RunEvent,
        detail?: CommitDetail
    ): void;
}
export interface RunHistory {
    readonly revision: number;
    // Newest first. Unreadable rows are returned as raw text for the caller to reject.
    readonly checkpoints: readonly unknown[];
    readonly entries: readonly LedgerEntry[];
    // Attempts that were reserved or dispatched but never settled.
    readonly unsettled: readonly Attempt[];
    readonly attempts: number;
    readonly aiCalls: number;
}
export interface RunOverview extends RunRef {
    readonly revision: number;
    readonly status: RunStatus | 'Unsupported';
    // Owner that still renews its claim. A killed process leaves an expired one.
    readonly owner: { readonly id: string; readonly leaseUntil: number } | null;
    readonly epoch: number;
}
export interface RunStore extends UnitOfWork {
    reserve(
        serviceId: string,
        runId: string,
        expectedRevision: number,
        attempt: Attempt,
        fence?: Fence
    ): void;
    // Written immediately before the browser call. After this the effect is uncertain.
    dispatching(ref: RunRef, attemptId: string, fence: Fence): void;
    // Records a model reservation so a crash cannot refund it.
    countAi(ref: RunRef, aiCalls: number, fence: Fence): void;
    claim(ref: RunRef, lease: Lease, fence: Fence): void;
    release(ref: RunRef, lease: Lease, fence: Fence): void;
    load(serviceId: string, runId: string): ReportView;
    events(serviceId: string, runId: string): readonly RunEvent[];
    history(ref: RunRef): RunHistory;
    close(): void;
}
/** Ownership and cross-process requests, separate from the run contents. */
export interface RunControl {
    locate(runId: string): RunOverview;
    locateRequest(requestId: string): RunOverview;
    // Fails while another live owner holds the run. Success invalidates earlier fences.
    acquire(ref: RunRef, owner: OwnerClaim): Fence;
    renew(ref: RunRef, fence: Fence, leaseUntil: number): void;
    relinquish(ref: RunRef, fence: Fence): void;
    submit(ref: RunRef, command: RunCommand, at: number): void;
    // Returns pending commands once, in submission order.
    drain(ref: RunRef, fence: Fence): readonly RunCommand[];
}
export interface OwnerClaim {
    readonly ownerId: string;
    readonly now: number;
    readonly leaseUntil: number;
    // Previous owner whose process is known to be gone, although its lease is current.
    readonly evict?: string;
}
export interface OwnerIdentity {
    readonly id: string;
    // True only when the owner is certainly gone, e.g. its local process no longer exists.
    gone(ownerId: string): boolean;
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
    execute(request: ExploreRequest, signal?: AbortSignal): Promise<Receipt>;
}
export interface BuildReport {
    execute(serviceId: string, runId: string, formats: readonly Format[]): Promise<Receipt>;
}
export interface ResumeExploration {
    execute(request: ResumeRequest, signal?: AbortSignal): Promise<Receipt>;
}
/** Works on a live run through its owner, and on a stopped one directly. */
export interface StopExploration {
    execute(runId: string, how: 'pause' | 'cancel', signal?: AbortSignal): Promise<RunSummary>;
}
export interface ListRequests {
    execute(runId: string): RunSummary;
}
export interface ResolveRequest {
    execute(requestId: string, decision: Decision, signal?: AbortSignal): Promise<RunSummary>;
}
export interface TargetGuard {
    check(url: URL, allowLocal: boolean): Promise<void>;
}
