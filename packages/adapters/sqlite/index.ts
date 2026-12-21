import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
    attemptSchema,
    eventSchema,
    reportSchema,
    type Attempt,
    type ReportView,
    type RunEvent,
} from '@ade/contracts';
import type { RunStore } from '@ade/ports';
import { migrate, transaction } from './migrations.js';
import { insertDispatch, project } from './projection.js';
import { validateEvent, validateView } from './validation.js';

function decode(value: unknown): unknown {
    if (typeof value !== 'string') throw new Error('Invalid persisted payload');
    return JSON.parse(value);
}

function start(db: DatabaseSync, view: ReportView): void {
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
}

function advance(db: DatabaseSync, view: ReportView, expected: number): void {
    const { serviceId, runId, revision, scope, run } = view;
    const result = db
        .prepare(
            `UPDATE run SET revision=?,stopped=?,snapshot=?
        WHERE service_id=? AND id=? AND revision=? AND scope=? AND stopped=0`
        )
        .run(
            revision,
            Number(run.stopReason !== null),
            JSON.stringify(view),
            serviceId,
            runId,
            expected,
            JSON.stringify(scope)
        );
    if (result.changes !== 1) throw new Error('Stale revision or inactive run');
}

export class SQLiteRunStoreAdapter implements RunStore {
    readonly #db: DatabaseSync;

    constructor(root: string) {
        mkdirSync(root, { recursive: true, mode: 0o700 });
        this.#db = new DatabaseSync(path.join(root, 'ade.sqlite'));
        try {
            migrate(this.#db);
        } catch (error) {
            this.close();
            throw error;
        }
    }

    reserve(serviceId: string, runId: string, expectedRevision: number, attempt: Attempt): void {
        const input = attemptSchema.parse(attempt);
        transaction(this.#db, () => {
            const run = this.#db
                .prepare(`SELECT revision FROM run WHERE service_id=? AND id=? AND stopped=0`)
                .get(serviceId, runId);
            if (run?.['revision'] !== expectedRevision)
                throw new Error('Stale revision or inactive run');
            insertDispatch(this.#db, serviceId, runId, input);
        });
    }

    commit(expectedRevision: number, view: ReportView, event: RunEvent): void {
        const report = reportSchema.parse(view);
        const message = eventSchema.parse(event);
        validateView(report, report.serviceId, report.runId, expectedRevision + 1);
        validateEvent(report, message);
        transaction(this.#db, () => {
            if (expectedRevision === 0) start(this.#db, report);
            else advance(this.#db, report, expectedRevision);
            project(this.#db, report);
            this.#db
                .prepare('INSERT INTO outbox VALUES(?,?,?,?,?)')
                .run(
                    message.serviceId,
                    message.runId,
                    message.seq,
                    message.id,
                    JSON.stringify(message)
                );
        });
    }

    load(serviceId: string, runId: string): ReportView {
        const row = this.#db
            .prepare('SELECT revision,snapshot FROM run WHERE service_id=? AND id=?')
            .get(serviceId, runId);
        if (!row || typeof row['revision'] !== 'number') throw new Error('Run not found');
        const report = reportSchema.parse(decode(row['snapshot']));
        validateView(report, serviceId, runId, row['revision']);
        return report;
    }

    events(serviceId: string, runId: string): readonly RunEvent[] {
        const rows = this.#db
            .prepare(
                `SELECT seq,payload FROM outbox
            WHERE service_id=? AND run_id=? ORDER BY seq`
            )
            .all(serviceId, runId);
        return rows.map((row) => {
            const event = eventSchema.parse(decode(row['payload']));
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

    close(): void {
        this.#db.close();
    }
}
