import { randomUUID } from 'node:crypto';
import type { QaRequest } from '@ade/contracts';
import type {
    Clock,
    QaAdvisorPort,
    QaArchivePort,
    QaBrowserPort,
    QaEvent,
    QaProjectPort,
    QaReceipt,
    RunQa,
    TargetGuard,
} from '@ade/ports';
import { PatientAdvisor } from './advisor.js';
import { Desk } from './desk.js';
import { QaSession } from './session.js';

export interface QaDependencies {
    readonly project: QaProjectPort;
    readonly archive: QaArchivePort;
    readonly advisor: QaAdvisorPort;
    readonly browser: () => QaBrowserPort;
    readonly guard: TargetGuard;
    readonly clock: Clock;
    readonly observe?: (event: QaEvent) => void;
}
const loopback = /^(?:localhost|.+\.localhost|127(?:\.\d{1,3}){3}|\[::1\])$/u;

/** QA changes data. Another computer therefore needs the word of the user. */
export async function admit(
    { url, isolated }: Pick<QaRequest, 'url' | 'isolated'>,
    guard: TargetGuard
): Promise<URL> {
    const target = new URL(url);
    if (target.username !== '' || target.password !== '') throw new Error('Sensitive URL');
    await guard.check(target, true);
    if (!isolated && !loopback.test(target.hostname))
        throw new Error('QA needs an isolated target');
    return target;
}

export class RunQaHandler implements RunQa {
    constructor(private readonly deps: QaDependencies) {}
    async execute(request: QaRequest, cancel?: AbortSignal): Promise<QaReceipt> {
        const { project, archive, advisor, browser, clock, observe = () => null } = this.deps;
        const { origin } = await admit(request, this.deps.guard);
        const state = await project.load(request.project);
        // A document that cannot be read could hide the very criterion that fails.
        if (state.problems.length > 0) throw new Error('QA documents have problems');
        if (state.specs.length === 0) throw new Error('No QA documents');
        const startedAt = clock.now();
        const runId = 'qa-' + randomUUID();
        const place = { project: request.project, runId };
        const desk = new Desk(state, place, { project, archive, clock });
        const patient = new PatientAdvisor(advisor);
        const session = new QaSession({ request, desk, advisor: patient, browser, observe });
        const { retests, charters } = session.plan();
        // Nothing has been opened or written yet. Even a retest may end in a question.
        if (request.ai && retests.length + charters.length > 0) await advisor.ready?.();
        const deadline = AbortSignal.timeout(request.maxDurationMs);
        const stopReason = await session.run(retests, { cancel, deadline });
        const gate = await desk.finish();
        const { outcomes, bugs, bugFiles } = desk;
        const times = { startedAt, finishedAt: clock.now() };
        const result = { outcomes, bugs, gate, stopReason, ...times };
        const report = { version: 1, runId, origin, ai: request.ai, ...result } as const;
        return { report, bugFiles, files: await archive.publish(report) };
    }
}
