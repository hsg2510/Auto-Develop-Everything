import { createHash, randomUUID } from 'node:crypto';
import {
    requestSchema,
    scopeSchema,
    type ExploreRequest,
    type Limits,
    type Receipt,
    type Scope,
} from '@ade/contracts';
import { ExplorationRun, profiles, unsafeUrl } from '@ade/exploration';
import { ExplorationOrchestrator, RunRecord, type Plan, type Runtime } from '@ade/orchestration';
import type { BuildReport, Launched, RunObserver, StartExploration, TargetGuard } from '@ade/ports';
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
function effectsFor(request: ExploreRequest, isolated: boolean): readonly string[] {
    const allow = [...new Set(['read', 'ui', ...(request.allow ?? [])])];
    if (allow.includes('external') || (!isolated && allow.length > 2))
        throw new Error('Restricted capability');
    return allow;
}
function scopeFor(request: ExploreRequest, url: URL): Scope {
    const environment = request.environment ?? 'unknown';
    const isolated = request.isolated ?? false;
    const role = request.role ?? 'guest';
    const local = request.allowLocal ?? false;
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
        ai: request.ai ?? !local,
        screenshots: request.screenshots ?? false,
    });
}
function limitsFor(request: ExploreRequest): Limits {
    const base = profiles[request.profile ?? 'deep'];
    const keys = ['maxActions', 'maxDepth', 'maxDurationMs', 'maxAi', 'stagnation'] as const;
    const limits = { ...base, workers: request.workers ?? base.workers };
    for (const key of keys) limits[key] = Math.min(base[key], request[key] ?? base[key]);
    return limits;
}
/** Everything a run needs besides its own identity, ownership and cancellation. */
export type RunDependencies = Omit<Runtime, 'signal' | 'fence'>;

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
        const scope = scopeFor(request, url);
        await this.guard.check(url, request.allowLocal ?? false);
        const plan = this.#plan(request, url, scope);
        const { serviceId, runId } = plan;
        return launch({ serviceId, runId }, async (observer) =>
            this.#run(plan, request, observer, signal)
        );
    }
    #plan(request: ExploreRequest, url: URL, scope: Scope): Plan {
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
            const runtime = { ...this.deps, observers, fence, signal: active };
            await new ExplorationOrchestrator(record, runtime).start();
        });
        return this.report.execute(serviceId, runId, ['html', 'json']);
    }
}
