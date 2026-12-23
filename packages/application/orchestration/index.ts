import type {
    Attempt,
    Effect,
    Evidence,
    LedgerChange,
    RecoveryRecord,
    RunCommand,
} from '@ade/contracts';
import { Service } from '@ade/exploration';
import { Analyst } from './analyst.js';
import type { Reconstruction } from './checkpoint.js';
import { CleanupDesk } from './cleanup.js';
import { Frontier } from './frontier.js';
import { RunJournal, type Runtime } from './journal.js';
import { Navigator } from './navigator.js';
import { WorkerPool, type Ending, type PoolDesks } from './pool.js';
import type { RunRecord } from './record.js';
import { RecoveryDesk } from './recovery.js';
import { RequestDesk } from './requests.js';
import { RequestResolver } from './resolver.js';
import { ExplorationRules } from './rules.js';
import { POSTPONED } from './scheduler.js';
import { SessionDesk } from './sessions.js';
import { Shortcuts } from './shortcuts.js';
import { Worker } from './worker.js';
import { RecordLookup } from './lookup.js';
import { WriteDesk } from './writes.js';

export { assertMatches, reconstruct, type Reconstruction } from './checkpoint.js';
export { StaleLeaseError, type Boundary, type Runtime } from './journal.js';
export { RunRecord, formats, type Plan } from './record.js';

export interface Continuation {
    readonly found: Reconstruction;
    readonly unsettled: readonly Attempt[];
    readonly cause: RecoveryRecord['cause'];
    readonly commands: readonly RunCommand[];
    readonly amendments: readonly {
        readonly effect: Effect;
        readonly change: 'grant' | 'revoke';
    }[];
    // False handles the commands only and leaves the run as it was.
    readonly explore: boolean;
    // Something that the run had before and that is not available any more.
    readonly warnings?: readonly string[];
}

/** Runs one exploration from its first step, or from where another process left it. */
export class ExplorationOrchestrator {
    readonly #journal: RunJournal;
    readonly #desks: PoolDesks;
    readonly #cleanup: CleanupDesk;
    readonly #lookup: RecordLookup;
    readonly #workers: readonly Worker[];
    readonly #lead: Worker;
    constructor(
        private readonly record: RunRecord,
        runtime: Runtime
    ) {
        const journal = new RunJournal(record, runtime);
        const requests = new RequestDesk(journal);
        const sessions = new SessionDesk(journal, requests);
        const lookup = new RecordLookup(journal, sessions);
        const writes = new WriteDesk(journal, requests, lookup);
        const resolver = new RequestResolver(journal, requests, sessions, writes);
        const frontier = new Frontier(journal, requests);
        this.#journal = journal;
        this.#desks = { requests, sessions, writes, resolver, frontier };
        this.#lookup = lookup;
        this.#cleanup = new CleanupDesk(journal, lookup);
        const aids = {
            rules: new ExplorationRules(journal, requests),
            analyst: new Analyst(journal),
            shortcuts: new Shortcuts(record),
        };
        const hire = (index: number) => {
            const id = 'w' + String(index + 1);
            const navigator = new Navigator(id, runtime.browser(), journal, aids);
            return new Worker(id, navigator, journal, { sessions, writes });
        };
        this.#lead = hire(0);
        const extra = Math.max(0, record.run.snapshot().limits.workers - 1);
        this.#workers = [this.#lead, ...Array.from({ length: extra }, (_, i) => hire(i + 1))];
    }
    /** The evidence of an analyzed project belongs to the run from its first step on. */
    async start(source: Evidence | null = null): Promise<void> {
        const { plan } = this.record;
        if (!new Service(plan.scope).contains(plan.url)) throw new Error('Scope mismatch');
        await this.#journal.commit('RunStarted', [
            { type: 'started' },
            ...(source ? [{ type: 'sourced', evidence: source } as const] : []),
        ]);
        await this.#guarded(async () => this.#begin());
    }
    async #begin(): Promise<Ending> {
        const { role } = this.record.plan.scope;
        const opened = await this.#lead.navigator.open(role, { kind: 'seed' });
        const reason = this.#journal.stop() ?? 'Failed';
        return opened.status === 'done' ? this.#explore() : { type: 'finish', reason };
    }
    async resume(how: Continuation): Promise<void> {
        const { found, unsettled, cause, commands, amendments, explore, warnings = [] } = how;
        for (const message of warnings) this.record.warn(message);
        await this.#journal.commit('RunResumed', [{ type: 'resumed' }]);
        await this.#guarded(async () => {
            const changes = amendments.map((item): LedgerChange => ({ type: 'policy', ...item }));
            if (changes.length > 0) await this.#journal.commit('PolicyAmended', changes);
            await new RecoveryDesk(this.#journal, this.#desks.writes, this.#lookup).run(
                this.#lead.navigator,
                found,
                unsettled,
                cause
            );
            if (explore) await this.#desks.writes.catchUp(this.#lead.navigator);
            return this.#carryOn(commands, explore, cause);
        });
    }
    async #carryOn(
        commands: readonly RunCommand[],
        explore: boolean,
        cause: Continuation['cause']
    ): Promise<Ending> {
        for (const command of commands) {
            if (command.type === 'cancel') return { type: 'finish', reason: 'Cancelled' };
            if (command.type === 'pause') return { type: 'pause' };
            await this.#desks.resolver.handle(
                this.#lead.navigator,
                command.requestId,
                command.decision
            );
        }
        // The previous process may have died before it saw the first screen.
        if (explore) return this.record.states.all().length === 0 ? this.#begin() : this.#explore();
        return { type: cause === 'waiting' ? 'wait' : 'pause' };
    }
    async #explore(): Promise<Ending> {
        return new WorkerPool(this.#journal, this.#workers, this.#desks).run();
    }
    /** Stores how the run ended. After a storage failure it stays open for a later resume. */
    async #guarded(run: () => Promise<Ending>): Promise<void> {
        try {
            const ending = await run();
            if (ending.type === 'finish') await this.#finish(ending.reason);
            else {
                const waits = ending.type === 'wait';
                await this.#journal.commit(waits ? 'RunWaiting' : 'RunPaused', [
                    ...this.#summaries(),
                    { type: waits ? 'waiting' : 'paused' },
                ]);
            }
        } finally {
            await Promise.allSettled(this.#workers.map(async (w) => w.navigator.close()));
        }
    }
    async #finish(reason: Extract<Ending, { type: 'finish' }>['reason']): Promise<void> {
        this.#journal.beginCleanup();
        if (reason === 'Cancelled') await this.#cleanup.keep('run-cancelled');
        else if (reason === 'RateLimited') await this.#cleanup.keep('rate-limited');
        else if (this.record.plan.cleanup) {
            await this.#desks.writes.catchUp(this.#lead.navigator);
            await this.#cleanup.run(this.#lead.navigator);
        } else await this.#cleanup.keep('cleanup-disabled');
        // Removing its own records can leave nothing behind that still waits.
        const pending = this.record.scheduler
            .pending()
            .some(({ reason: why }) => why !== POSTPONED);
        const final = reason === 'Waiting' && !pending ? 'Exhausted' : reason;
        await this.#journal.commit('RunFinished', [
            ...this.#summaries(),
            { type: 'finished', reason: final },
        ]);
    }
    #summaries(): readonly LedgerChange[] {
        return this.#workers
            .filter((worker) => worker.used)
            .map((worker) => ({ type: 'worker', record: worker.summary(this.#journal.now) }));
    }
}
