import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
    requestSchema,
    scopeSchema,
    type ExploreRequest,
    type Format,
    type Receipt,
    type Limits,
    type Scope,
} from '@ade/contracts';
import { profiles, ExplorationRun, unsafeUrl } from '@ade/exploration';
import { ExplorationOrchestrator, type Runtime, type Plan } from '@ade/orchestration';
import type {
    RunStore,
    ArtifactStore,
    BrowserPort,
    ReportRenderer,
    StartExploration,
    BuildReport,
    TargetGuard,
} from '@ade/ports';

const formatsSchema = z
    .array(z.enum(['html', 'json']))
    .min(1)
    .max(2);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/u);
export class BuildReportHandler implements BuildReport {
    constructor(
        private readonly store: RunStore,
        private readonly files: ArtifactStore,
        private readonly renderer: ReportRenderer
    ) {}
    async execute(serviceId: string, runId: string, formats: readonly Format[]): Promise<Receipt> {
        const selected = formatsSchema.parse(formats);
        const view = this.store.load(id.parse(serviceId), id.parse(runId));
        const evidence = [];
        for (const item of view.evidence) evidence.push(await this.files.check(item));
        const bundle = this.renderer.render({ ...view, evidence }, [...new Set(selected)]);
        const files = await this.files.publish(serviceId, runId, bundle);
        return {
            serviceId,
            runId,
            revision: view.revision,
            stopReason: view.run.stopReason,
            features: view.features.length,
            files,
        };
    }
}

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
function scopeFor(request: ExploreRequest, url: URL): Scope {
    const environment = request.environment ?? 'unknown';
    const isolated = request.isolated ?? false;
    const role = request.role ?? 'guest';
    const local = request.allowLocal ?? false;
    if (isolated && environment !== 'sandbox') throw new Error('Expected sandbox');
    const allow = [...new Set(['read', 'ui', ...(request.allow ?? [])])];
    if (allow.includes('external') || (!isolated && allow.length > 2))
        throw new Error('Restricted capability');
    const key = JSON.stringify([url.href, environment, role]);
    const serviceId =
        request.serviceId ?? 'svc-' + createHash('sha256').update(key).digest('hex').slice(0, 20);
    return scopeSchema.parse({
        serviceId,
        origin: url.origin,
        environment,
        role,
        isolated,
        allow,
        policyVersion: 1,
        ai: request.ai ?? !local,
        screenshots: request.screenshots ?? false,
    });
}
function limitsFor(request: ExploreRequest): Limits {
    const base = profiles[request.profile ?? 'deep'];
    const keys = ['maxActions', 'maxDepth', 'maxDurationMs', 'maxAi', 'stagnation'] as const;
    const limits = { ...base };
    for (const key of keys) limits[key] = Math.min(base[key], request[key] ?? base[key]);
    return limits;
}
export interface StartDependencies extends Omit<Runtime, 'browser' | 'run' | 'signal'> {
    readonly browser: () => BrowserPort;
    readonly guard: TargetGuard;
}
export class StartExplorationHandler implements StartExploration {
    constructor(
        private readonly deps: StartDependencies,
        private readonly report: BuildReport
    ) {}
    async execute(
        input: ExploreRequest,
        signal: AbortSignal = new AbortController().signal
    ): Promise<Receipt> {
        const request = requestSchema.parse(input);
        const url = seed(request.url);
        const scope = scopeFor(request, url);
        await this.deps.guard.check(url, request.allowLocal ?? false);
        const plan: Plan = {
            url: url.href,
            scope,
            serviceId: scope.serviceId,
            runId: 'run-' + randomUUID(),
            profile: request.profile ?? 'deep',
            strategy: request.strategy ?? 'mixed',
        };
        const limits = limitsFor(request);
        const run = new ExplorationRun(plan.runId, plan.serviceId, limits, this.deps.clock.now());
        const orchestration = new ExplorationOrchestrator(plan, {
            ...this.deps,
            run,
            signal,
            browser: this.deps.browser(),
        });
        await orchestration.execute();
        return this.report.execute(plan.serviceId, plan.runId, ['html', 'json']);
    }
}
