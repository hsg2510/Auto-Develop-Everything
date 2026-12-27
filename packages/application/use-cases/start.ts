import { createHash, randomUUID } from 'node:crypto';
import {
    UNLIMITED,
    requestSchema,
    scopeSchema,
    type Evidence,
    type ExploreRequest,
    type Limits,
    type ModelSource,
    type Receipt,
    type Scope,
    type SourceCatalog,
} from '@ade/contracts';
import { ExplorationRun, profiles, unsafeUrl } from '@ade/exploration';
import { ExplorationOrchestrator, RunRecord, type Plan, type Runtime } from '@ade/orchestration';
import type {
    BuildReport,
    Launched,
    ModelCatalog,
    RunObserver,
    SourceAnalyzer,
    StartExploration,
    TargetGuard,
} from '@ade/ports';
import type { BaselineFinder } from './baselines.js';
import { launch } from './launch.js';
import type { RunOwnership } from './ownership.js';

function seed(raw: string): URL {
    const url = URL.parse(raw);
    if (
        !url ||
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        unsafeUrl(url.href)
    )
        throw new Error('Invalid or restricted start URL');
    url.search = '';
    if (!url.hash.startsWith('#/')) url.hash = '';
    const decoded = decodeURIComponent(url.pathname + url.hash);
    if (/@|[?&=]|[\w-]{25,}|\d{6,}|secret|session|login|auth|passcode/iu.test(decoded))
        throw new Error('Sensitive URL');
    return url;
}
const everything = ['input', 'unknown', 'create', 'update', 'delete'];
function effectsFor(request: ExploreRequest, isolated: boolean): readonly string[] {
    const live = request.liveChanges === true;
    const allow = [...new Set(['read', 'ui', ...(request.allow ?? (live ? everything : []))])];
    // An isolated copy has its own rules, which prove more before they change anything.
    if (allow.includes('external') || (isolated ? live : !live && allow.length > 2))
        throw new Error('Restricted capability');
    return allow;
}
/** Local data stays on this computer unless the request allows a model. */
function modelFor({ ai, allowLocal }: ExploreRequest, preferred: ModelSource | undefined) {
    const allowed = ai ?? allowLocal !== true;
    return { ai: allowed, ...(allowed && preferred !== undefined && { provider: preferred }) };
}
function scopeFor(request: ExploreRequest, url: URL, preferred: ModelSource | undefined): Scope {
    const environment = request.environment ?? 'unknown';
    const isolated = request.isolated ?? false;
    const role = request.role ?? 'guest';
    if (isolated && environment !== 'sandbox') throw new Error('Expected sandbox');
    if (request.login?.role === role) throw new Error('Login role must differ');
    const key = JSON.stringify([url.href, environment, role]);
    const serviceId =
        request.serviceId ?? 'svc-' + createHash('sha256').update(key).digest('hex').slice(0, 20);
    return scopeSchema.parse({
        serviceId,
        origin: url.origin,
        environment,
        role,
        isolated,
        allow: effectsFor(request, isolated),
        policyVersion: 2,
        ...modelFor(request, preferred),
        screenshots: request.screenshots ?? false,
        ...paceFor(request, url),
        ...(request.designHosts === undefined ? {} : { designHosts: request.designHosts }),
        ...(request.scriptHosts === undefined ? {} : { scriptHosts: request.scriptHosts }),
        ...(request.liveChanges === true ? { liveChanges: true } : {}),
    });
}
// A service on this computer only slows itself down.
const loopback = /^(?:localhost|.+\.localhost|127(?:\.\d{1,3}){3}|\[::1\])$/iu;
const PACE_MS = 2000;
function paceFor({ paceMs }: ExploreRequest, { hostname }: URL): { readonly paceMs?: number } {
    const pace = paceMs ?? (loopback.test(hostname) ? 0 : PACE_MS);
    return pace === 0 ? {} : { paceMs: pace };
}
const endless = { maxActions: UNLIMITED, maxDurationMs: UNLIMITED, maxAi: UNLIMITED };
/** Depth and stagnation stay: they tell when nothing new is left, not how much may be spent. */
function limitsFor(request: ExploreRequest): Limits {
    const profile = profiles[request.profile ?? 'deep'];
    const base = request.unlimited === true ? { ...profile, ...endless } : profile;
    const keys = ['maxActions', 'maxDepth', 'maxDurationMs', 'maxAi', 'stagnation'] as const;
    const limits = { ...base, workers: request.workers ?? base.workers };
    for (const key of keys) limits[key] = Math.min(base[key], request[key] ?? base[key]);
    return limits;
}
/** Everything a run needs besides its own identity, ownership and cancellation. */
export type RunDependencies = Omit<Runtime, 'signal' | 'fence' | 'model'> &
    Readonly<{ analyzer: SourceAnalyzer; models: ModelCatalog }>;

export class StartExplorationHandler implements StartExploration {
    constructor(
        private readonly deps: RunDependencies,
        private readonly guard: TargetGuard,
        private readonly ownership: RunOwnership,
        private readonly report: BuildReport,
        private readonly baselines: BaselineFinder
    ) {}
    async execute(input: ExploreRequest, signal?: AbortSignal): Promise<Receipt> {
        const { done } = await this.launch(input, signal);
        return done;
    }
    async launch(
        input: ExploreRequest,
        signal: AbortSignal = new AbortController().signal
    ): Promise<Launched> {
        const request = requestSchema.parse(input);
        const url = seed(request.url);
        const scope = scopeFor(request, url, this.deps.models.preferred);
        await this.guard.check(url, request.allowLocal ?? false);
        if (scope.ai && limitsFor(request).maxAi > 0)
            await this.deps.models.open(scope.provider).ready?.();
        // A folder that cannot be read ends the request before a run exists.
        const source = request.source ? await this.deps.analyzer.analyze(request.source) : null;
        const plan = this.#plan(request, url, { scope, source });
        const { serviceId, runId } = plan;
        return launch({ serviceId, runId }, async (observer) =>
            this.#run(plan, request, observer, signal)
        );
    }
    #plan(
        request: ExploreRequest,
        url: URL,
        { scope, source }: Readonly<{ scope: Scope; source: SourceCatalog | null }>
    ): Plan {
        const { profile, strategy, mode, login, cleanup, since } = request;
        return {
            url: url.href,
            scope,
            serviceId: scope.serviceId,
            runId: 'run-' + randomUUID(),
            profile: profile ?? 'deep',
            strategy: strategy ?? 'mixed',
            mode: mode ?? 'autonomous',
            login: login ?? null,
            cleanup: cleanup ?? true,
            baseline: since === undefined ? null : this.baselines.choose(scope, since),
            source,
        };
    }
    async #run(
        plan: Plan,
        request: ExploreRequest,
        observer: RunObserver,
        signal: AbortSignal
    ): Promise<Receipt> {
        const { serviceId, runId } = plan;
        const limits = limitsFor(request);
        const observers = [...this.deps.observers, observer];
        const run = new ExplorationRun(runId, serviceId, limits, this.deps.clock.now());
        const record = new RunRecord(plan, run);
        const fence = this.ownership.first();
        await this.ownership.guard({ serviceId, runId }, fence, signal, async (active) => {
            const model = this.deps.models.open(plan.scope.provider);
            const runtime = { ...this.deps, model, observers, fence, signal: active };
            await new ExplorationOrchestrator(record, runtime).start(await this.#keep(plan));
        });
        return this.report.execute(serviceId, runId, ['html', 'json']);
    }
    /** Keeps what was read with the run, so a later report does not need the project. */
    async #keep({ serviceId, runId, source }: Plan): Promise<Evidence | null> {
        if (!source) return null;
        const data = new TextEncoder().encode(JSON.stringify(source));
        const capturedAt = source.analyzedAt;
        return this.deps.files.save({ serviceId, runId, kind: 'source', data, capturedAt });
    }
}
