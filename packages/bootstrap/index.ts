import { PlaywrightRuntime } from '@ade/playwright-adapter';
import { SkydiveLoginAdapter } from '@ade/skydive';
import { SQLiteRunStoreAdapter } from '@ade/sqlite';
import { FileSystemAdapter } from '@ade/filesystem';
import { TimedModelDecorator, ValidatedModelProvider } from '@ade/analysis';
import { ReportBundleRenderer } from '@ade/reporting';
import type {
    BuildReport,
    LoginAssistPort,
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
import { NetworkTargetGuard } from './target.js';

export { createQaAgent, type QaAgent, type QaAgentOptions } from './qa.js';

// No model adapter or credentials are loaded for local-only runs and report exports.
const codex: ModelProviderPort = {
    async propose(input, signal) {
        const { CodexCliAdapter } = await import('@ade/codex-cli');
        return new CodexCliAdapter().propose(input, signal);
    },
};
// The compiler that reads a project is loaded only for a run that names one.
const analyzer: SourceAnalyzer = {
    async analyze(request) {
        const { TypeScriptAnalyzer } = await import('@ade/source-analyzer');
        return new TypeScriptAnalyzer(() => Date.now()).analyze(request);
    },
};
export interface AgentOptions {
    readonly root?: string;
    readonly model?: ModelProviderPort;
    readonly observers?: readonly RunObserver[];
    readonly onModelTime?: (durationMs: number) => void;
    /** How long a worker may keep a task without a sign of life. */
    readonly leaseMs?: number;
    /** Called at each persistence boundary. Crash tests end the process there. */
    readonly probe?: NonNullable<RunDependencies['probe']>;
}
function modelFor(options: AgentOptions, now: () => number): ModelProviderPort {
    const provider = new ValidatedModelProvider(options.model ?? codex);
    return options.onModelTime
        ? new TimedModelDecorator(provider, now, options.onModelTime)
        : provider;
}
// The command is unofficial, so it is used only when its owner names it.
function assistants(): readonly LoginAssistPort[] {
    const executable = process.env['ADE_SKYDIVE_CLI'] ?? '';
    return executable === '' ? [] : [new SkydiveLoginAdapter({ executable })];
}
function browsersFor(root: string, guard: TargetGuard): PlaywrightRuntime {
    return new PlaywrightRuntime({
        root,
        assistants: assistants(),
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
        model: modelFor(options, clock.now),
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
