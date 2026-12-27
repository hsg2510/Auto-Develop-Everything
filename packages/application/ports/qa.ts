import type {
    Bug,
    Charter,
    QaCheck,
    QaGate,
    QaLedger,
    QaMove,
    QaPage,
    QaReport,
    QaRequest,
    QaReview,
    QaSignal,
    QaStep,
    Spec,
    SpecProblem,
    TestCase,
} from '@ade/contracts';

export interface QaVisit {
    /** Opened first in every visit. It may carry an access token, so it is never recorded. */
    readonly entry: string;
    /** Opened next, on the origin of the entry. */
    readonly path: string;
    /** Replaces `{{unique}}`, so that data of earlier visits cannot decide a check. */
    readonly unique: string;
    /** Selects the test account behind `{{account.id}}` and `{{account.secret}}`. */
    readonly role: string;
}
export type QaStepResult =
    | {
          readonly status: 'done';
          /** What a `remember` step has seen, for a model that cannot look back. */
          readonly content?: string;
      }
    | {
          readonly status: 'failed';
          readonly reason:
              | 'target-missing'
              | 'target-ambiguous'
              | 'target-disabled'
              | 'target-covered'
              | 'option-missing'
              | 'account-missing'
              | 'left-service'
              | 'page-unavailable'
              | 'failed';
      };
/**
 * One isolated browser that uses the service like a person. Handles never leave the adapter.
 * `read` and `holds` reject with `page-unavailable` when the page no longer answers.
 */
export interface QaBrowserPort {
    open(visit: QaVisit): Promise<QaStepResult>;
    act(step: QaStep): Promise<QaStepResult>;
    /** Placeholders stand where their values appear, and secrets are masked. */
    read(): Promise<QaPage>;
    /** Waits a short time for the condition, as a person would. */
    holds(check: QaCheck): Promise<boolean>;
    /** WebP or PNG with masked credentials, or undefined when the page cannot be captured. */
    capture(): Promise<Uint8Array | undefined>;
    close(): Promise<void>;
}
export interface QaAccounts {
    read(role: string): { readonly id: string; readonly secret: string } | undefined;
}

export interface QaPast {
    readonly step: QaStep;
    readonly result: QaStepResult;
}
export interface QaTurn {
    readonly charter: Charter;
    readonly spec: Pick<Spec, 'title' | 'purpose' | 'exclusions' | 'preconditions' | 'fields'>;
    readonly page: QaPage;
    readonly history: readonly QaPast[];
    /** Why the previous conclusion was not accepted. */
    readonly objection?: string;
    readonly turnsLeft: number;
    readonly stepsLeft: number;
}
/** A failure that a fresh visit has reproduced. */
export interface QaClaim {
    readonly charter: Charter;
    readonly spec: QaTurn['spec'];
    readonly steps: readonly QaStep[];
    readonly check: QaCheck;
    readonly expected: string;
    readonly actual: string;
    readonly page: QaPage;
    /** What the target of a `same` check showed before. The page shows what it became. */
    readonly remembered?: string;
}
/** Proposes steps and conclusions. Rejects when the provider cannot answer. */
export interface QaAdvisorPort {
    /** Rejects if the user has to do something, such as sign in, before a run can start. */
    ready?(): Promise<void>;
    next(turn: QaTurn, signal?: AbortSignal): Promise<QaMove>;
    review(claim: QaClaim, signal?: AbortSignal): Promise<QaReview>;
}

export interface QaProjectState {
    readonly specs: readonly Spec[];
    readonly problems: readonly SpecProblem[];
    readonly warnings: readonly SpecProblem[];
    readonly tests: readonly TestCase[];
    readonly bugs: readonly Bug[];
    readonly ledger: QaLedger;
}
/** Documents, tests and bug reports of the project under development. */
export interface QaProjectPort {
    load(project: string): Promise<QaProjectState>;
    /** Returns the path of the report relative to the project. */
    saveBug(project: string, bug: Bug, capture?: string): Promise<string>;
    saveLedger(project: string, ledger: QaLedger): Promise<void>;
}
/** Files of one QA run, outside of the project's version control. */
export interface QaArchivePort {
    /** Returns the file name inside the folder of the run. */
    capture(runId: string, name: string, data: Uint8Array): Promise<string>;
    /** Writes the report as JSON and Markdown. Returns absolute paths. */
    publish(report: QaReport): Promise<readonly string[]>;
}
export type QaEvent =
    | { readonly kind: 'planned'; readonly charters: number; readonly retests: number }
    | { readonly kind: 'started'; readonly id: string }
    | { readonly kind: 'signal'; readonly id: string; readonly signal: QaSignal }
    | { readonly kind: 'finished'; readonly id: string; readonly result: string };
export interface QaReceipt {
    readonly report: QaReport;
    readonly files: readonly string[];
    readonly bugFiles: readonly string[];
}
export interface RunQa {
    execute(request: QaRequest, signal?: AbortSignal): Promise<QaReceipt>;
}
/** Reads the project only. Opens no browser and calls no model. */
export interface CheckQa {
    execute(project: string): Promise<QaGate>;
}

/** A map summary never receives implementation text, paths or test data. */
export interface MapSummaryPort {
    summarize(title: string, criteria: readonly string[], signal: AbortSignal): Promise<string>;
}
