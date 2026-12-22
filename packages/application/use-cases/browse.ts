import type { Comparison, ReportView, RunCard, RunDetail } from '@ade/contracts';
import { compareRuns } from '@ade/knowledge';
import type {
    ArtifactStore,
    BrowseRuns,
    RunCatalog,
    RunListing,
    RunRef,
    RunStore,
    StoredEvidence,
} from '@ade/ports';
import { sameTarget, type BaselineFinder } from './baselines.js';
import type { RunOwnership } from './ownership.js';
import { readRun, withFindings, withoutAccountLabel } from './reader.js';

/** Lists, opens and compares stored runs for a person who looks at them. */
export class RunBrowser implements BrowseRuns {
    constructor(
        private readonly store: RunStore,
        private readonly catalog: RunCatalog,
        private readonly files: ArtifactStore,
        private readonly ownership: RunOwnership,
        private readonly baselines: BaselineFinder
    ) {}
    list(): readonly RunCard[] {
        return this.catalog.list().map((run) => this.#card(run));
    }
    detail(runId: string): RunDetail {
        const run = this.catalog.listing(runId);
        return { run: this.#card(run), requests: this.catalog.requests(run) };
    }
    async view(ref: RunRef): Promise<ReportView> {
        return withFindings(withoutAccountLabel(readRun(this.store, ref)), this.files);
    }
    compare(serviceId: string, headRunId: string, baseRunId?: string): Comparison {
        const runs = this.catalog.list().filter((run) => run.serviceId === serviceId);
        const head = runs.find(({ runId }) => runId === headRunId);
        if (!head) throw new Error('Run not found');
        const before = runs.filter(({ startedAt }) => startedAt < head.startedAt);
        const base =
            baseRunId === undefined
                ? before.find((run) => sameTarget(run, head))
                : runs.find(({ runId }) => runId === baseRunId);
        if (!base) throw new Error(baseRunId === undefined ? 'No earlier run' : 'Run not found');
        if (base.runId === head.runId) throw new Error('Runs must differ');
        const earlier = runs
            .filter((run) => run.startedAt < base.startedAt && sameTarget(run, base))
            .map((run) => ({ runId: run.runId, featureIds: this.catalog.featureIds(run) }));
        const [first, second] = [base, head].map((run) => this.store.load(serviceId, run.runId));
        if (!first || !second) throw new Error('Run not found');
        return compareRuns(first, second, {
            earlier,
            foundations: this.baselines.foundations(first),
        });
    }
    async evidence(ref: RunRef, evidenceId: string): Promise<StoredEvidence | undefined> {
        const { evidence } = this.store.load(ref.serviceId, ref.runId);
        const found = evidence.find(({ id }) => id === evidenceId);
        const data = found && (await this.files.read(found));
        return found && data ? { evidence: found, data } : undefined;
    }
    #card(run: RunListing): RunCard {
        const { owner: _owner, epoch: _epoch, ...card } = run;
        const active = this.ownership.live(run);
        const interrupted = run.status === 'Running' && !active;
        return { ...card, active, status: interrupted ? 'Interrupted' : run.status };
    }
}
