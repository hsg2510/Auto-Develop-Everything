import { setTimeout as delay } from 'node:timers/promises';
import {
    resumeSchema,
    type Decision,
    type InterventionRecord,
    type Receipt,
    type ResumeRequest,
    type RunCommand,
    type RunSummary,
} from '@ade/contracts';
import type {
    BuildReport,
    Clock,
    Launched,
    ListRequests,
    ResolveRequest,
    ResumeExploration,
    RunControl,
    RunOverview,
    RunStore,
    StopExploration,
} from '@ade/ports';
import type { RunContinuation } from './continuation.js';
import { launch } from './launch.js';
import type { RunOwnership } from './ownership.js';

const POLL_MS = 200;
// A running task may still finish its browser step and its model call.
const ANSWER_MS = 120_000;
// The user signs in by hand in the window that the other process opened.
const LOGIN_MS = 6 * 60_000;

/** Reads a run from outside, whoever owns it. */
export class RunInspector implements ListRequests {
    constructor(
        private readonly store: RunStore,
        private readonly control: RunControl,
        private readonly ownership: RunOwnership
    ) {}
    execute(runId: string): RunSummary {
        return this.summary(this.control.locate(runId));
    }
    summary(run: RunOverview): RunSummary {
        const { serviceId, runId, revision, status } = run;
        const active = this.ownership.live(run);
        const requests = this.store.load(serviceId, runId).autonomy?.interventions ?? [];
        return {
            serviceId,
            runId,
            revision,
            active,
            requests,
            status: status === 'Running' && !active ? 'Interrupted' : status,
        };
    }
}
export interface ControlDependencies {
    readonly control: RunControl;
    readonly ownership: RunOwnership;
    readonly inspector: RunInspector;
    readonly continuation: RunContinuation;
    readonly report: BuildReport;
    readonly clock: Clock;
}
/** Sends a request to the process that owns the run and waits until its effect is stored. */
async function ask(
    { control, inspector, clock }: ControlDependencies,
    run: RunOverview,
    command: RunCommand,
    done: (summary: RunSummary) => boolean
): Promise<RunSummary> {
    const limit = command.type === 'resolve' && command.decision === 'login' ? LOGIN_MS : ANSWER_MS;
    const deadline = clock.now() + limit;
    control.submit(run, command, clock.now());
    for (;;) {
        const summary = inspector.execute(run.runId);
        if (done(summary) || !summary.active) return summary;
        if (clock.now() >= deadline) throw new Error('Run did not answer');
        await delay(POLL_MS);
    }
}

export class ResumeExplorationHandler implements ResumeExploration {
    constructor(private readonly deps: ControlDependencies) {}
    async execute(input: ResumeRequest, signal?: AbortSignal): Promise<Receipt> {
        const { done } = await this.launch(input, signal);
        return done;
    }
    async launch(
        input: ResumeRequest,
        signal: AbortSignal = new AbortController().signal
    ): Promise<Launched> {
        const { runId, mode, allow } = resumeSchema.parse(input);
        const run = this.deps.control.locate(runId);
        const { serviceId } = run;
        return launch({ serviceId, runId }, async (observer) => {
            const change = { mode, allow };
            await this.deps.continuation.execute(run, { signal, observer, explore: true, change });
            return this.deps.report.execute(serviceId, runId, ['html', 'json']);
        });
    }
}
export class StopExplorationHandler implements StopExploration {
    constructor(private readonly deps: ControlDependencies) {}
    async execute(
        runId: string,
        how: 'pause' | 'cancel',
        signal: AbortSignal = new AbortController().signal
    ): Promise<RunSummary> {
        const { control, ownership, inspector, continuation, report } = this.deps;
        const run = control.locate(runId);
        const stopped = ({ status }: RunSummary) =>
            status === 'Finished' || (how === 'pause' && status === 'Paused');
        const summary = inspector.summary(run);
        // A waiting run already stands still. Pausing it would only hide what it waits for.
        const still = ({ status, active }: RunSummary) =>
            how === 'pause' && status === 'Waiting' && !active;
        if (still(summary) || (stopped(summary) && !summary.active)) return summary;
        if (ownership.live(run)) {
            const answered = await ask(this.deps, run, { type: how }, stopped);
            // It may also have been resumed and come to rest again before anyone looked.
            if (stopped(answered) || still(answered)) return answered;
        }
        const commands: readonly RunCommand[] = [{ type: how }];
        await continuation.execute(control.locate(runId), { commands, signal, explore: false });
        await report.execute(run.serviceId, runId, ['html', 'json']);
        return inspector.execute(runId);
    }
}
export class ResolveRequestHandler implements ResolveRequest {
    constructor(private readonly deps: ControlDependencies) {}
    async execute(
        requestId: string,
        decision: Decision,
        signal: AbortSignal = new AbortController().signal
    ): Promise<RunSummary> {
        const { control, ownership, inspector, continuation, report } = this.deps;
        const run = control.locateRequest(requestId);
        const find = ({ requests }: RunSummary) => requests.find(({ id }) => id === requestId);
        const before = find(inspector.summary(run));
        if (!before) throw new Error('Request not found');
        if (settled(before)) throw new Error('Request is closed');
        const command: RunCommand = { type: 'resolve', requestId, decision };
        if (ownership.live(run)) {
            const answered = await ask(this.deps, run, command, (summary) => {
                const now = find(summary);
                const checking = now?.status === 'Submitted' || now?.status === 'Rechecking';
                return now !== undefined && now.updatedAt > before.updatedAt && !checking;
            });
            const after = find(answered);
            if (after && after.updatedAt > before.updatedAt) return answered;
        }
        const next = { commands: [command], signal, explore: false };
        await continuation.execute(control.locateRequest(requestId), next);
        await report.execute(run.serviceId, run.runId, ['html', 'json']);
        return inspector.execute(run.runId);
    }
}
function settled({ status }: InterventionRecord): boolean {
    return status === 'Resolved' || status === 'Cancelled';
}
