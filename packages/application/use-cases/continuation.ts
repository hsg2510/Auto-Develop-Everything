import type {
    AutonomyView,
    Effect,
    RecoveryRecord,
    ReportView,
    ResumeRequest,
    RunCommand,
    Scope,
} from '@ade/contracts';
import { changeable } from '@ade/contracts';
import {
    ExplorationOrchestrator,
    assertMatches,
    reconstruct,
    type Continuation,
    type Plan,
} from '@ade/orchestration';
import type { RunObserver, RunOverview, TargetGuard } from '@ade/ports';
import type { BaselineFinder } from './baselines.js';
import type { RunOwnership } from './ownership.js';
import { sourceOf, type StoredSource } from './reader.js';
import type { RunDependencies } from './start.js';

export interface NextStep {
    readonly commands?: readonly RunCommand[];
    readonly explore: boolean;
    readonly change?: Pick<ResumeRequest, 'mode' | 'allow'>;
    readonly signal: AbortSignal;
    readonly observer?: RunObserver;
}
// Replaying the ledger applies every amendment again, so it has to start before the first one.
function original(scope: Scope, amendments: AutonomyView['amendments']): Scope {
    let allow = [...scope.allow];
    for (const { effect, change } of amendments.toReversed()) {
        allow = allow.filter((item) => item !== effect);
        if (change === 'revoke') allow.push(effect);
    }
    return { ...scope, allow };
}
type Known = Readonly<{ baselines: BaselineFinder; source: StoredSource | undefined }>;
function planOf(view: ReportView, change: NextStep['change'], known: Known): Plan {
    const { autonomy, scope, serviceId, runId, url, profile, strategy } = view;
    if (!autonomy) throw new Error('Run cannot be resumed');
    return {
        serviceId,
        runId,
        url,
        profile,
        strategy,
        scope: original(scope, autonomy.amendments),
        mode: change?.mode ?? autonomy.mode,
        login: autonomy.login,
        cleanup: autonomy.cleanup ?? true,
        baseline: autonomy.baseline
            ? known.baselines.load({ serviceId, runId: autonomy.baseline.runId })
            : null,
        source: known.source?.catalog ?? null,
    };
}
function amendments(scope: Scope, wanted: readonly Effect[] | undefined) {
    if (wanted === undefined) return [];
    const target = new Set<Effect>(['read', 'ui', ...wanted]);
    const granted = [...target].filter((effect) => !scope.allow.includes(effect));
    if (target.has('external') || (granted.length > 0 && !changeable(scope)))
        throw new Error('Restricted capability');
    return [
        ...granted.map((effect) => ({ effect, change: 'grant' }) as const),
        ...scope.allow
            .filter((effect) => !target.has(effect))
            .map((effect) => ({ effect, change: 'revoke' }) as const),
    ];
}
/** Whether the step may open a screen that nobody has seen yet. */
function visits({ explore, commands = [] }: NextStep): boolean {
    return (
        explore ||
        commands.some(
            (item) => item.type === 'resolve' && !['defer', 'cancel'].includes(item.decision)
        )
    );
}
function asks({ scope, run }: ReportView): boolean {
    return scope.ai && run.aiCalls < run.limits.maxAi;
}
const causes: Partial<Record<RunOverview['status'], RecoveryRecord['cause']>> = {
    Running: 'interrupted',
    Paused: 'paused',
    Waiting: 'waiting',
};

/** Takes over a run that no process is working on and moves it one step further. */
export class RunContinuation {
    constructor(
        private readonly deps: RunDependencies,
        private readonly guard: TargetGuard,
        private readonly ownership: RunOwnership,
        private readonly baselines: BaselineFinder
    ) {}
    async execute(run: RunOverview, step: NextStep): Promise<void> {
        const cause = causes[run.status];
        if (cause === undefined)
            throw new Error(
                run.status === 'Finished' ? 'Run is finished' : 'Run cannot be resumed'
            );
        const { serviceId, runId } = run;
        const view = this.deps.store.load(serviceId, runId);
        const model = this.deps.models.open(view.scope.provider);
        // Nothing has changed yet, so the user can sign in and try again.
        if (visits(step) && asks(view)) await model.ready?.();
        const fence = this.ownership.acquire(run);
        // Commands to the previous owner. Whoever sent them carries them out without it.
        this.deps.control.drain(run, fence);
        await this.ownership.guard({ serviceId, runId }, fence, step.signal, async (signal) => {
            const { record, continuation, url } = await this.#restore(run, step, cause);
            // The address may point somewhere else than when the run was started.
            await this.guard.check(new URL(url), true);
            const orchestrator = new ExplorationOrchestrator(record, {
                ...this.deps,
                model,
                observers: [...this.deps.observers, ...(step.observer ? [step.observer] : [])],
                fence,
                signal,
            });
            await orchestrator.resume(continuation);
        });
    }
    async #restore(run: RunOverview, step: NextStep, cause: RecoveryRecord['cause']) {
        const { store, files } = this.deps;
        const view = store.load(run.serviceId, run.runId);
        const history = store.history(run);
        const source = await sourceOf(view, files);
        const plan = planOf(view, step.change, { baselines: this.baselines, source });
        const found = reconstruct(plan, view.run, history);
        assertMatches(found.record, { ...view, ...modeOf(view, plan) });
        const continuation: Continuation = {
            found,
            cause,
            unsettled: history.unsettled,
            commands: step.commands ?? [],
            amendments: amendments(view.scope, step.change?.allow),
            explore: step.explore,
            warnings: source?.catalog === null ? ['source-unavailable'] : [],
        };
        return { record: found.record, continuation, url: view.url };
    }
}
// The mode is chosen anew on every start, so a different one is not a recovery error.
function modeOf({ autonomy }: ReportView, { mode }: Plan): Pick<ReportView, 'autonomy'> {
    return autonomy ? { autonomy: { ...autonomy, mode } } : {};
}
