import type {
    Breach,
    BrowserQaCard,
    ExploreAction,
    ExploreHistory,
    ExploreReport,
    BrowserQaRequest,
    BrowserQaScene,
    ScreenState,
    BrowserQaTransition,
} from '@ade/contracts';
import type { CheckAnswer, CheckHands } from './qa-agent.js';

/** Runs the browser QA code of a project. Every call has a process of its own without any rights. */
export interface ExplorerHostPort {
    /** Rejects with `sandbox-unavailable` where code of a project cannot be confined. */
    ready(): Promise<void>;
    describe(folder: string): Promise<CheckAnswer<BrowserQaCard>>;
    observe(
        folder: string,
        hands: CheckHands,
        signal: AbortSignal
    ): Promise<CheckAnswer<ScreenState>>;
    /** What the project wants to be tried on this screen. */
    actions(folder: string, scene: BrowserQaScene): Promise<CheckAnswer<readonly ExploreAction[]>>;
    judge(folder: string, transition: BrowserQaTransition): Promise<CheckAnswer<readonly Breach[]>>;
}
/** A copy of the code whose files no longer change. */
export interface SealedBrowserQa {
    readonly folder: string;
    close(): Promise<void>;
}
/** Projects and targets do not share what they have tried. */
export interface HistoryScope {
    readonly project: string;
    readonly target: URL;
}
export interface BrowserQaFilesPort {
    /**
     * Rejects with `Project folder not found`, `Browser QA missing`, `Browser QA linked elsewhere`
     * or `Browser QA too large`.
     */
    seal(project: string): Promise<SealedBrowserQa>;
    /** Empty when there is none or when it cannot be read. It only decides about the order. */
    history(scope: HistoryScope): Promise<ExploreHistory>;
    remember(scope: HistoryScope, history: ExploreHistory): Promise<void>;
    /** Returns the file name inside the folder of the run. */
    capture(runId: string, name: string, data: Uint8Array): Promise<string>;
    /** Returns absolute paths. */
    publish(report: ExploreReport): Promise<readonly string[]>;
}
/** Without names of screens and actions. A project may make them from what the page shows. */
export type ExploreEvent =
    | { readonly kind: 'visit'; readonly start: string }
    | {
          readonly kind: 'acted';
          /** Undefined when it was carried out. */
          readonly trouble?: string;
      }
    | { readonly kind: 'found'; readonly invariant: string; readonly status: string };
export interface ExploreReceipt {
    readonly report: ExploreReport;
    readonly files: readonly string[];
}
export interface ExploreApp {
    execute(request: BrowserQaRequest, signal?: AbortSignal): Promise<ExploreReceipt>;
}
