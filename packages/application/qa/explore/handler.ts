import { randomInt, randomUUID } from 'node:crypto';
import type {
    BrowserQaCard,
    ExploreHistory,
    ExploreReport,
    BrowserQaRequest,
} from '@ade/contracts';
import type {
    BrowserQaFilesPort,
    Clock,
    ExploreApp,
    ExploreEvent,
    ExploreReceipt,
    ExplorerHostPort,
    InspectingBrowserPort,
    TargetGuard,
} from '@ade/ports';
import { ExplorationMap, exploreVerdict, inScope, seeded } from '@ade/quality';
import { admit } from '../run.js';
import { Explorer, type Explored } from './explorer.js';

export interface ExploreDependencies {
    readonly files: BrowserQaFilesPort;
    readonly host: ExplorerHostPort;
    readonly browser: () => InspectingBrowserPort;
    readonly guard: TargetGuard;
    readonly clock: Clock;
    readonly observe?: (event: ExploreEvent) => void;
}
interface Task {
    readonly request: BrowserQaRequest;
    readonly target: URL;
    readonly folder: string;
    readonly card: BrowserQaCard;
    readonly runId: string;
    readonly cancel: AbortSignal | undefined;
}
const nothing: ExploreHistory = { version: 1, tries: [] };

/** Explores a service with the code of its project. No model takes part. */
export class ExploreAppHandler implements ExploreApp {
    constructor(private readonly deps: ExploreDependencies) {}
    async execute(request: BrowserQaRequest, cancel?: AbortSignal): Promise<ExploreReceipt> {
        const { guard, host, files, clock } = this.deps;
        const target = await admit(request, guard);
        await host.ready();
        const sealed = await files.seal(request.project);
        try {
            const { folder } = sealed;
            const card = await describeBrowserQa(this.deps.host, folder);
            const startedAt = clock.now();
            const runId = 'browser-qa-' + randomUUID();
            const seed = request.seed ?? randomInt(0x1_00_00_00_00);
            const task = { request, target, folder, card, runId, cancel };
            const { explored, screens } = await this.#explore(task, seed);
            const times = { startedAt, finishedAt: clock.now() };
            const about = { version: 1, runId, origin: target.origin, seed, ...times } as const;
            const verdict = exploreVerdict(explored);
            const report: ExploreReport = { ...about, verdict, ...explored, screens };
            return { report, files: await files.publish(report) };
        } finally {
            await sealed.close();
        }
    }

    async #explore(
        { request, target, folder, card, runId, cancel }: Task,
        seed: number
    ): Promise<{ explored: Explored; screens: ExploreReport['screens'] }> {
        const { files, host, browser, observe = () => null } = this.deps;
        const { url: entry, maxSteps, maxDurationMs } = request;
        const scope = { project: request.project, target };
        const before = request.history ? await files.history(scope) : nothing;
        const map = new ExplorationMap(before, seeded(seed));
        const deadline = AbortSignal.timeout(maxDurationMs);
        const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
        const keep = (name: string, data: Uint8Array) => files.capture(runId, name, data);
        const visits = { host, browser, folder, card, entry, signal };
        const explorer = new Explorer({ ...visits, map, maxSteps, cancel, keep, observe });
        const explored = await explorer.run();
        if (request.history) await files.remember(scope, map.history);
        return { explored, screens: map.screens };
    }
}

export async function describeBrowserQa(
    host: ExplorerHostPort,
    folder: string
): Promise<BrowserQaCard> {
    const described = await host.describe(folder);
    if (described.status === 'failed') throw new Error('Browser QA invalid: ' + described.reason);
    const { value: card } = described;
    const outside = card.starts.find((start) => !inScope(card, start));
    if (outside !== undefined)
        throw new Error(`Browser QA invalid: allow.paths 밖의 시작 화면입니다: ${outside}`);
    return card;
}
