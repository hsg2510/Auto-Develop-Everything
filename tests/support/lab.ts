import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type {
    Decision,
    ExploreRequest,
    ModelSource,
    Receipt,
    ReportView,
    ResumeRequest,
    RunSummary,
} from '@ade/contracts';
import { FileSystemAdapter } from '@ade/filesystem';
import type { ModelCatalog, ModelProviderPort } from '@ade/ports';
import type { PlaywrightRuntime } from '@ade/playwright-adapter';
import { ReportBundleRenderer } from '@ade/reporting';
import { FeatureMapAgentFacade } from '@ade/sdk';
import { SQLiteRunStoreAdapter } from '@ade/sqlite';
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
import { FakeSite, origin } from './site.js';

type Probe = NonNullable<RunDependencies['probe']>;
export interface ProcessOptions {
    readonly probe?: Probe;
    readonly leaseMs?: number;
    readonly model?: ModelProviderPort;
    readonly models?: ModelCatalog;
    /** Only recorded. The process still asks `model`. */
    readonly provider?: ModelSource | undefined;
    readonly analyzer?: RunDependencies['analyzer'];
    /** Real browsers instead of the service in memory. */
    readonly runtime?: Pick<PlaywrightRuntime, 'browser' | 'sessions'>;
}
const silent: ModelProviderPort = { propose: () => Promise.reject(new Error('No model')) };
/** One explorer process. After `kill` nothing it still does can reach the disk or the site. */
export class FakeProcess {
    readonly store: SQLiteRunStoreAdapter;
    readonly files: FileSystemAdapter;
    readonly #start: StartExplorationHandler;
    readonly #resume: ResumeExplorationHandler;
    readonly #stop: StopExplorationHandler;
    readonly #resolve: ResolveRequestHandler;
    readonly #inspector: RunInspector;
    readonly browser: RunBrowser;
    /** The same process as programs and the server use it. */
    readonly agent: FeatureMapAgentFacade;
    #dead = false;

    constructor(
        readonly id: string,
        private readonly lab: Lab,
        options: ProcessOptions
    ) {
        this.store = new SQLiteRunStoreAdapter(lab.root);
        const store = this.#mortal(this.store);
        const files = new FileSystemAdapter(lab.root);
        this.files = files;
        const clock = { now: () => lab.now() };
        const deps: RunDependencies = {
            store,
            files,
            clock,
            control: store,
            models: options.models ?? {
                preferred: options.provider,
                open: () => options.model ?? silent,
            },
            analyzer: options.analyzer ?? {
                analyze: () => Promise.reject(new Error('No source')),
            },
            observers: [],
            sessions: options.runtime?.sessions ?? lab.site.sessionPort(),
            browser: () => this.#mortal((options.runtime ?? lab.site).browser()),
            leaseMs: options.leaseMs,
            probe: options.probe,
        };
        const guard = { check: () => Promise.resolve() };
        const gone = (other: string) => lab.dead.has(other);
        const ownership = new RunOwnership(store, { id, gone }, clock);
        const report = new BuildReportHandler(store, files, new ReportBundleRenderer());
        const baselines = new BaselineFinder(store, store);
        this.browser = new RunBrowser(store, store, files, ownership, baselines);
        const inspector = new RunInspector(store, store, ownership);
        const continuation = new RunContinuation(deps, guard, ownership, baselines);
        const shared = { control: store, ownership, inspector, continuation, report, clock };
        this.#inspector = inspector;
        this.#start = new StartExplorationHandler(deps, guard, ownership, report, baselines);
        this.#resume = new ResumeExplorationHandler(shared);
        this.#stop = new StopExplorationHandler(shared);
        this.#resolve = new ResolveRequestHandler(shared);
        this.agent = new FeatureMapAgentFacade(this.#start, report, store, {
            resume: this.#resume,
            stop: this.#stop,
            resolve: this.#resolve,
            requests: inspector,
            browse: this.browser,
        });
    }
    #mortal<T extends object>(target: T): T {
        return new Proxy(target, {
            get: (object, key) => {
                const value: unknown = Reflect.get(object, key, object);
                if (typeof value !== 'function') return value;
                return (...args: unknown[]): unknown => {
                    if (this.#dead) throw new Error('Process is gone');
                    return Reflect.apply(value, object, args);
                };
            },
        });
    }
    kill(): never {
        this.#dead = true;
        this.lab.dead.add(this.id);
        throw new Error('Killed');
    }
    explore(request: Partial<ExploreRequest> = {}, signal?: AbortSignal): Promise<Receipt> {
        return this.#start.execute({ ...defaults, ...request }, signal);
    }
    resume(request: ResumeRequest): Promise<Receipt> {
        return this.#resume.execute(request);
    }
    stop(runId: string, how: 'pause' | 'cancel'): Promise<RunSummary> {
        return this.#stop.execute(runId, how);
    }
    resolve(requestId: string, decision: Decision): Promise<RunSummary> {
        return this.#resolve.execute(requestId, decision);
    }
    requests(runId: string): RunSummary {
        return this.#inspector.execute(runId);
    }
    view({ serviceId, runId }: Pick<Receipt, 'serviceId' | 'runId'>): ReportView {
        return this.store.load(serviceId, runId);
    }
}
export const defaults: ExploreRequest = {
    url: origin + '/',
    serviceId: 'shop',
    environment: 'sandbox',
    isolated: true,
    allow: ['input', 'create', 'update', 'delete'],
    ai: false,
    profile: 'test',
    maxActions: 250,
    login: { role: 'member', account: 'primary', policy: 'auto' },
};

/** A data directory and a site that several processes use one after the other or together. */
export class Lab {
    readonly dead = new Set<string>();
    /**
     * The clock of the computer, which all processes read. A test that sets it decides how much
     * time passes, however slowly the test itself runs.
     */
    now: () => number = () => Date.now();
    readonly #processes: FakeProcess[] = [];
    private constructor(
        readonly root: string,
        readonly site: FakeSite
    ) {}
    static async create(): Promise<Lab> {
        // Every commit waits for the disk. On a slow one, a folder in memory saves most of that time.
        const chosen = process.env['ADE_TEST_DATA_DIR'] ?? '';
        const parent = chosen === '' ? tmpdir() : path.resolve(chosen);
        return new Lab(await mkdtemp(path.join(parent, 'ade-lab-')), new FakeSite());
    }
    process(options: ProcessOptions = {}): FakeProcess {
        const item = new FakeProcess('p' + String(this.#processes.length + 1), this, options);
        this.#processes.push(item);
        return item;
    }
    /** Lets so much time pass at once. */
    skip(ms: number): void {
        const before = this.now;
        this.now = () => before() + ms;
    }
    async [Symbol.asyncDispose](): Promise<void> {
        for (const { store } of this.#processes) store.close();
        await rm(this.root, { recursive: true, force: true });
    }
}
