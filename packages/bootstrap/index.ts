import { PlaywrightRuntime } from '@ade/playwright-adapter';
import { SQLiteRunStoreAdapter } from '@ade/sqlite';
import { FileSystemAdapter } from '@ade/filesystem';
import { TimedModelDecorator, ValidatedModelProvider } from '@ade/analysis';
import { ReportBundleRenderer } from '@ade/reporting';
import type { Provider } from '@ade/contracts';
import type {
    BuildReport,
    ModelCatalog,
    ModelProviderPort,
    RunCatalog,
    RunObserver,
    SourceAnalyzer,
    TargetGuard,
} from '@ade/ports';
import { FeatureMapAgentFacade, type RunCommands } from '@ade/sdk';
import {
    BaselineFinder,
    BuildReportHandler,
    ResolveRequestHandler,
    ResumeExplorationHandler,
    RunBrowser,
    RunContinuation,
    RunInspector,
    RunOwnership,
    StartExplorationHandler,
    StopExplorationHandler,
    type RunDependencies,
} from '@ade/use-cases';
import { EnvironmentCredentials } from './credentials.js';
import { ProcessIdentity } from './owner.js';
import { analystOf, DEFAULT_PROVIDER, missing } from './providers.js';
import { NetworkTargetGuard } from './target.js';

export { DEFAULT_PROVIDER } from './providers.js';
export { createQaAgent, type QaAgent, type QaAgentOptions } from './qa.js';
export {
    onboardingState,
    inspectBrowserQa,
    createBrowserQa,
    type BrowserQa,
    type BrowserQaOptions,
} from './browser-qa.js';
export {
    createQaWorkshop,
    type QaWorkshop,
    type QaWorkshopOptions,
    type EvidenceOptions,
} from './qa-agent.js';

export {
    createProjectDesk,
    launcherTrouble,
    managesProjects,
    projectData,
    type ProjectDesk,
    type ProjectStatus,
} from './project.js';

// The compiler that reads a project is loaded only for a run that names one.
const analyzer: SourceAnalyzer = {
    async analyze(request) {
        const { TypeScriptAnalyzer } = await import('@ade/source-analyzer');
        return new TypeScriptAnalyzer(() => Date.now()).analyze(request);
    },
};
export interface AgentOptions {
    readonly root?: string;
    /** Which installed CLI new runs ask. A resumed run asks the one it started with. */
    readonly provider?: Provider;
    /** Used in place of the installed CLIs. */
    readonly model?: ModelProviderPort;
    readonly observers?: readonly RunObserver[];
    readonly onModelTime?: (durationMs: number) => void;
    /** How long a worker may keep a task without a sign of life. */
    readonly leaseMs?: number;
    /** Called at each persistence boundary. Crash tests end the process there. */
    readonly probe?: NonNullable<RunDependencies['probe']>;
}
function modelsFor(options: AgentOptions, now: () => number): ModelCatalog {
    const { model, provider = DEFAULT_PROVIDER, onModelTime } = options;
    return {
        preferred: model ? 'custom' : provider,
        open(recorded) {
            // A run that recorded nothing is older than the choice between providers.
            const analyst = recorded === 'custom' ? missing : analystOf(recorded ?? 'codex');
            const checked = new ValidatedModelProvider(model ?? analyst);
            return onModelTime ? new TimedModelDecorator(checked, now, onModelTime) : checked;
        },
    };
}
function browsersFor(root: string, guard: TargetGuard): PlaywrightRuntime {
    return new PlaywrightRuntime({
        root,
        credentials: new EnvironmentCredentials(),
        // Loopback was accepted explicitly when the run was started.
        reachable: (url) => guard.check(url, true),
    });
}
interface Shared {
    readonly deps: RunDependencies;
    readonly report: BuildReport;
    readonly guard: TargetGuard;
    readonly ownership: RunOwnership;
    readonly baselines: BaselineFinder;
    readonly catalog: RunCatalog;
}
function commandsFor(parts: Shared): RunCommands {
    const { deps, report, guard, ownership, baselines, catalog } = parts;
    const { store, control, clock, files } = deps;
    const inspector = new RunInspector(store, control, ownership);
    const continuation = new RunContinuation(deps, guard, ownership, baselines);
    const shared = { control, ownership, inspector, continuation, report, clock };
    return {
        resume: new ResumeExplorationHandler(shared),
        stop: new StopExplorationHandler(shared),
        requests: inspector,
        resolve: new ResolveRequestHandler(shared),
        browse: new RunBrowser(store, catalog, files, ownership, baselines),
    };
}
export function createAgent(options: AgentOptions = {}): FeatureMapAgentFacade {
    const root = options.root ?? '.ade';
    const store = new SQLiteRunStoreAdapter(root);
    const files = new FileSystemAdapter(root);
    const clock = { now: () => Date.now() };
    const guard = new NetworkTargetGuard();
    const browsers = browsersFor(root, guard);
    const deps: RunDependencies = {
        store,
        files,
        clock,
        analyzer,
        control: store,
        models: modelsFor(options, clock.now),
        observers: options.observers ?? [],
        sessions: browsers.sessions,
        browser: () => browsers.browser(),
        leaseMs: options.leaseMs,
        probe: options.probe,
    };
    const ownership = new RunOwnership(store, new ProcessIdentity(), clock);
    const report = new BuildReportHandler(store, files, new ReportBundleRenderer());
    const baselines = new BaselineFinder(store, store);
    const start = new StartExplorationHandler(deps, guard, ownership, report, baselines);
    const shared = { deps, report, guard, ownership, baselines, catalog: store };
    const commands = commandsFor(shared);
    return new FeatureMapAgentFacade(start, report, store, commands, () => browsers.close());
}
export { askStructured } from './structured.js';
export { summaryOf, mapSnapshot, checkDevelopment } from './map.js';
export { saveMap } from '@ade/qa-files';

export { inspectOriginalChecks } from './qa-agent.js';
