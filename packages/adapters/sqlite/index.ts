import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
    attemptSchema,
    eventSchema,
    reportSchema,
    scopeSchema,
    type Attempt,
    type InterventionRecord,
    type Lease,
    type ReportView,
    type RunCommand,
    type RunEvent,
    type Scope,
} from '@ade/contracts';
import type {
    CommitDetail,
    Fence,
    OwnerClaim,
    RunCatalog,
    RunControl,
    RunHistory,
    RunListing,
    RunOverview,
    RunRef,
    RunStore,
} from '@ade/ports';
import { Catalog } from './catalog.js';
import {
    countAiCalls,
    countAttempt,
    drainCommands,
    parseDetail,
    readHistory,
    saveJournal,
    submitCommand,
} from './journal.js';
import { migrate, transaction } from './migrations.js';
import {
    acquireRun,
    claimTask,
    locateRequest,
    locateRun,
    releaseTask,
    relinquishRun,
    requireActive,
    requireLease,
    requireOwner,
    saveOwner,
} from './ownership.js';
import { insertAttempt, markDispatching, project } from './projection.js';
import { readJson, readNumber } from './rows.js';
import { validateEvent, validateView } from './validation.js';

// The journal gives no lease time for a new run. This grace lets the owner renew first.
const firstLeaseMs = 30_000;

function start(db: DatabaseSync, view: ReportView, detail?: CommitDetail): void {
    const { serviceId, runId, revision, scope, run } = view;
    db.prepare('INSERT INTO service VALUES(?,?) ON CONFLICT DO NOTHING').run(
        serviceId,
        scope.origin
    );
    const row = db.prepare('SELECT origin FROM service WHERE id=?').get(serviceId);
    if (row?.['origin'] !== scope.origin) throw new Error('Service origin mismatch');
    db.prepare('INSERT INTO run VALUES(?,?,?,?,?,?)').run(
        serviceId,
        runId,
        revision,
        JSON.stringify(scope),
        Number(run.stopReason !== null),
        JSON.stringify(view)
    );
    if (detail) saveOwner(db, view, detail.fence, detail.entry.at + firstLeaseMs);
}

// The target of a run is fixed. Permissions may change only together with a journaled amendment.
function checkScope(before: Scope, after: Scope, detail?: CommitDetail): void {
    const fixed = [
        'serviceId',
        'origin',
        'environment',
        'role',
        'isolated',
        'policyVersion',
        'liveChanges',
    ] as const;
    const amended = detail?.entry.changes.some((change) => change.type === 'policy') ?? false;
    if (
        fixed.some((key) => before[key] !== after[key]) ||
        (!amended && JSON.stringify(before.allow) !== JSON.stringify(after.allow))
    ) {
        throw new Error('Run scope changed');
    }
}

function advance(
    db: DatabaseSync,
    view: ReportView,
    expected: number,
    detail?: CommitDetail
): void {
    const { serviceId, runId, revision, scope, run } = view;
    requireOwner(db, view, detail?.fence);
    requireActive(db, view, expected);
    const row = db
        .prepare('SELECT scope FROM run WHERE service_id=? AND id=?')
        .get(serviceId, runId);
    if (row) checkScope(scopeSchema.parse(readJson(row, 'scope')), scope, detail);
    db.prepare(
        'UPDATE run SET revision=?,stopped=?,scope=?,snapshot=? WHERE service_id=? AND id=?'
    ).run(
        revision,
        Number(run.stopReason !== null),
        JSON.stringify(scope),
        JSON.stringify(view),
        serviceId,
        runId
    );
}

export class SQLiteRunStoreAdapter implements RunStore, RunControl, RunCatalog {
    readonly #db: DatabaseSync;
    readonly #catalog: Catalog;

    constructor(root: string) {
        mkdirSync(root, { recursive: true, mode: 0o700 });
        const file = path.join(root, 'ade.sqlite');
        this.#db = new DatabaseSync(file);
        try {
            migrate(this.#db, file);
        } catch (error) {
            this.close();
            throw error;
        }
        this.#catalog = new Catalog(this.#db);
    }

    reserve(
        serviceId: string,
        runId: string,
        expectedRevision: number,
        attempt: Attempt,
        fence?: Fence
    ): void {
        const input = attemptSchema.parse(attempt);
        const ref = { serviceId, runId };
        transaction(this.#db, () => {
            requireOwner(this.#db, ref, fence);
            requireActive(this.#db, ref, expectedRevision);
            insertAttempt(this.#db, ref, input);
            countAttempt(this.#db, ref);
        });
    }

    dispatching(ref: RunRef, attemptId: string, fence: Fence): void {
        this.#owned(ref, fence, () => {
            markDispatching(this.#db, ref, attemptId);
        });
    }

    countAi(ref: RunRef, aiCalls: number, fence: Fence): void {
        this.#owned(ref, fence, () => {
            countAiCalls(this.#db, ref, aiCalls);
        });
    }

    claim(ref: RunRef, lease: Lease, fence: Fence): void {
        this.#owned(ref, fence, () => {
            claimTask(this.#db, ref, lease);
        });
    }

    release(ref: RunRef, lease: Lease, fence: Fence): void {
        this.#owned(ref, fence, () => {
            releaseTask(this.#db, ref, lease);
        });
    }

    commit(
        expectedRevision: number,
        view: ReportView,
        event: RunEvent,
        detail?: CommitDetail
    ): void {
        const report = reportSchema.parse(view);
        const message = eventSchema.parse(event);
        validateView(report, report.serviceId, report.runId, expectedRevision + 1);
        validateEvent(report, message);
        const journal = detail && parseDetail(report, detail);
        transaction(this.#db, () => {
            if (expectedRevision === 0) start(this.#db, report, journal);
            else advance(this.#db, report, expectedRevision, journal);
            if (journal?.lease) requireLease(this.#db, report, journal.lease);
            project(this.#db, report, journal !== undefined);
            const { serviceId, runId, seq, id } = message;
            this.#db
                .prepare('INSERT INTO outbox VALUES(?,?,?,?,?)')
                .run(serviceId, runId, seq, id, JSON.stringify(message));
            if (journal) saveJournal(this.#db, report, journal);
        });
    }

    load(serviceId: string, runId: string): ReportView {
        const row = this.#db
            .prepare('SELECT revision,snapshot FROM run WHERE service_id=? AND id=?')
            .get(serviceId, runId);
        if (!row) throw new Error('Run not found');
        const report = reportSchema.parse(readJson(row, 'snapshot'));
        validateView(report, serviceId, runId, readNumber(row, 'revision'));
        return report;
    }

    list(): readonly RunListing[] {
        return this.#catalog.list();
    }

    listing(runId: string): RunListing {
        return this.#catalog.listing(runId);
    }

    requests(ref: RunRef): readonly InterventionRecord[] {
        return this.#catalog.requests(ref);
    }

    featureIds(ref: RunRef): readonly string[] {
        return this.#catalog.featureIds(ref);
    }

    events(serviceId: string, runId: string, after = 0): readonly RunEvent[] {
        const rows = this.#db
            .prepare(
                `SELECT seq,payload FROM outbox
            WHERE service_id=? AND run_id=? AND seq>? ORDER BY seq`
            )
            .all(serviceId, runId, after);
        return rows.map((row) => {
            const event = eventSchema.parse(readJson(row, 'payload'));
            if (
                event.serviceId !== serviceId ||
                event.runId !== runId ||
                event.seq !== row['seq']
            ) {
                throw new Error('Invalid outbox event');
            }
            return event;
        });
    }

    history(ref: RunRef): RunHistory {
        return transaction(this.#db, () => readHistory(this.#db, ref), 'DEFERRED');
    }

    locate(runId: string): RunOverview {
        return locateRun(this.#db, runId);
    }

    locateRequest(requestId: string): RunOverview {
        return locateRequest(this.#db, requestId);
    }

    acquire(ref: RunRef, owner: OwnerClaim): Fence {
        return transaction(this.#db, () => acquireRun(this.#db, ref, owner));
    }

    renew(ref: RunRef, fence: Fence, leaseUntil: number): void {
        this.#owned(ref, fence, () => {
            saveOwner(this.#db, ref, fence, leaseUntil);
        });
    }

    relinquish(ref: RunRef, fence: Fence): void {
        relinquishRun(this.#db, ref, fence);
    }

    submit(ref: RunRef, command: RunCommand, at: number): void {
        transaction(this.#db, () => {
            submitCommand(this.#db, ref, command, at);
        });
    }

    drain(ref: RunRef, fence: Fence): readonly RunCommand[] {
        return this.#owned(ref, fence, () => drainCommands(this.#db, ref));
    }

    close(): void {
        this.#db.close();
    }

    #owned<T>(ref: RunRef, fence: Fence, work: () => T): T {
        return transaction(this.#db, () => {
            requireOwner(this.#db, ref, fence);
            return work();
        });
    }
}
