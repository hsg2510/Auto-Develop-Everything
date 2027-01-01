import type {
    AgentCoverage,
    AgentDraft,
    AgentManifest,
    AgentPlace,
    AgentReport,
    AgentRun,
    AgentVisit,
    AppData,
    CheckCall,
    CheckCard,
    CheckFault,
    CheckProblem,
    Json,
    Registration,
    SeenElement,
    SeeQuery,
    SourceFact,
    Spec,
    TestCase,
    Violation,
} from '@ade/contracts';
import type { QaBrowserPort, QaVisit } from './qa.js';

/** A visit that reads states and data, and that may carry a defect on purpose. */
export interface InspectingBrowserPort extends QaBrowserPort {
    open(visit: QaVisit, fault?: CheckFault): ReturnType<QaBrowserPort['open']>;
    /** Visible elements in the order of the document. Secrets are masked. */
    see(query: SeeQuery): Promise<readonly SeenElement[]>;
    /** Reads with the rights of the page, but past the page and its fault. Rejects with fixed words. */
    data(path: string): Promise<AppData>;
    /** How often the fault has changed something so far. */
    readonly disturbed: number;
}

/** Answers what a running check asks for. The only way from the sandbox to the service. */
export interface CheckHands {
    use(call: CheckCall): Promise<Json>;
}
/** Runs the functions of check modules. Every call has a process of its own without any rights. */
export interface CheckHostPort {
    /** Rejects with `sandbox-unavailable` where generated code cannot be confined. */
    ready(): Promise<void>;
    describe(folder: string): Promise<{
        readonly cards: readonly CheckCard[];
        readonly problems: readonly CheckProblem[];
    }>;
    observe(
        folder: string,
        check: string,
        hands: CheckHands,
        signal: AbortSignal
    ): Promise<CheckAnswer<Json>>;
    judge(folder: string, check: string, seen: Json): Promise<CheckAnswer<readonly Violation[]>>;
}
/** `failed`: the check itself went wrong, which says nothing about the service. */
export type CheckAnswer<T> =
    | { readonly status: 'done'; readonly value: T }
    | { readonly status: 'failed'; readonly reason: string };

export interface SourceExcerpt {
    /** Relative to the project, with forward slashes. */
    readonly file: string;
    readonly digest: string;
    /** Without keys and personal data. */
    readonly text: string;
    readonly test: boolean;
}
/** Reads files of a project that may be read. Never runs or changes them. */
export interface ProjectSourcesPort {
    /** Folders stand for the files in them. What is missing or confidential is left out. */
    read(project: string, paths: readonly string[]): Promise<readonly SourceExcerpt[]>;
    /** Files of the project that look like tests, in any language. */
    tests(project: string): Promise<readonly SourceExcerpt[]>;
    /** What the code says about screens, controls and addresses. */
    facts(project: string): Promise<readonly SourceFact[]>;
}

/** What an author has to know about the project. */
export interface AgentBrief {
    readonly specs: readonly Spec[];
    readonly tests: readonly TestCase[];
    readonly testFiles: readonly string[];
    readonly facts: readonly SourceFact[];
    readonly coverage: AgentCoverage;
    readonly changes: AgentChanges;
}
export interface AgentChanges {
    /** Only the code has changed. A new proof is enough. */
    readonly reprove: readonly string[];
    /** The document has changed, so the check may expect the wrong thing. */
    readonly rewrite: readonly string[];
    /** Nothing in the documents asks for the check any more. */
    readonly remove: readonly string[];
    /** Criteria on a screen that nothing watches. */
    readonly uncovered: readonly string[];
    readonly deferred?: readonly string[];
}
/** A copy of the draft whose files no longer change. */
export interface SealedAgent {
    readonly id: string;
    readonly folder: string;
    readonly manifest: AgentManifest;
    /** Digest of each check together with everything that it may import. */
    readonly modules: ReadonlyMap<string, string>;
}
export interface AgentFolders {
    readonly root: string;
    readonly draft: string;
    readonly brief: string;
}
/** Files of one agent, outside of the project. */
export interface AgentStorePort {
    /** Creates nothing. Rejects when the place lies in the project or a link leads out of it. */
    locate(place: AgentPlace): Promise<AgentFolders>;
    /** Writes the brief and the guide, and a draft unless there is one. */
    prepare(place: AgentPlace, brief: AgentBrief): Promise<AgentFolders>;
    current(place: AgentPlace): Promise<Registration | undefined>;
    /** The sealed files in use. Rejects when they differ from what was registered. */
    open(place: AgentPlace, registration: Registration): Promise<SealedAgent>;
    /**
     * Seals the draft, or the given files without touching the draft. Rejects with
     * `Agent draft missing` or `Agent draft invalid`.
     */
    seal(place: AgentPlace, files?: ReadonlyMap<string, string>): Promise<SealedAgent>;
    /** Puts a version in use at once. The earlier files stay. */
    register(place: AgentPlace, registration: Registration): Promise<void>;
    /** Files of the draft by their name. */
    read(place: AgentPlace): Promise<ReadonlyMap<string, string>>;
    /** Adds or replaces modules of the draft, and replaces its manifest. */
    write(
        place: AgentPlace,
        files: ReadonlyMap<string, string>,
        manifest: AgentManifest
    ): Promise<void>;
    /** Takes modules out of the draft and keeps them beside it. */
    reject(place: AgentPlace, files: readonly string[]): Promise<void>;
    capture(place: AgentPlace, runId: string, name: string, data: Uint8Array): Promise<string>;
    /** Returns absolute paths. */
    publish(place: AgentPlace, report: AgentReport): Promise<readonly string[]>;
}

export interface AuthorTask {
    readonly spec: Spec;
    /** Criteria that need a check now. */
    readonly wanted: readonly string[];
    readonly facts: readonly SourceFact[];
    readonly sources: readonly SourceExcerpt[];
    /** Files of the draft that belong to this feature. */
    readonly files: ReadonlyMap<string, string>;
    /** Why the last version was not accepted. */
    readonly objections: readonly CheckProblem[];
}
/** Writes checks. `*_MALFORMED_RESPONSE` means that asking again may help. */
export interface QaAuthorPort {
    ready?(): Promise<void>;
    write(task: AuthorTask, signal?: AbortSignal): Promise<AgentDraft>;
}

export type AgentEvent =
    | { readonly kind: 'checking'; readonly check: string; readonly fault?: string }
    | { readonly kind: 'checked'; readonly check: string; readonly result: string }
    | { readonly kind: 'writing'; readonly spec: string; readonly round: number };
export interface SetupReceipt {
    readonly folders: AgentFolders;
    readonly coverage: AgentCoverage;
    readonly changes: AgentChanges;
}
export interface ValidationReceipt {
    /** Null when the version in use was kept. */
    readonly registered: string | null;
    readonly proven: readonly string[];
    readonly disputed: readonly string[];
    readonly problems: readonly CheckProblem[];
    readonly coverage: AgentCoverage;
}
export interface SyncReceipt {
    readonly current: boolean;
    readonly changes: AgentChanges;
    readonly renewed: readonly string[];
    readonly problems: readonly CheckProblem[];
    readonly folders: AgentFolders;
}
export interface AgentReceipt {
    readonly report: AgentReport;
    readonly files: readonly string[];
}
/** Builds and keeps the QA agent of one project. */
export interface QaAgentWorkshop {
    setup(place: AgentPlace): Promise<SetupReceipt>;
    /** Checks the draft without a browser. Registers nothing. */
    inspect(place: AgentPlace): Promise<ValidationReceipt>;
    validate(visit: AgentVisit, signal?: AbortSignal): Promise<ValidationReceipt>;
    /** Validates these files instead of the draft, which stays as it is. */
    enroll(
        visit: AgentVisit,
        files: ReadonlyMap<string, string>,
        signal?: AbortSignal
    ): Promise<ValidationReceipt>;
    /** Lets the provider write what is missing, then validates it. */
    write(visit: AgentVisit, signal?: AbortSignal): Promise<ValidationReceipt>;
    /** Without an address it only tells what has changed. */
    sync(place: AgentPlace | AgentVisit, signal?: AbortSignal, e2e?: boolean): Promise<SyncReceipt>;
    run(request: AgentRun, signal?: AbortSignal): Promise<AgentReceipt>;
}
