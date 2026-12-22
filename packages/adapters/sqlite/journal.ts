import type { DatabaseSync } from 'node:sqlite';
import {
    attemptSchema,
    checkpointSchema,
    commandSchema,
    leaseSchema,
    ledgerSchema,
    type LedgerEntry,
    type ReportView,
    type RunCommand,
} from '@ade/contracts';
import type { CommitDetail, RunHistory, RunRef } from '@ade/ports';
import { releaseTask, requireResumable } from './ownership.js';
import { findRun, readJson, readNumber, readText, type Row } from './rows.js';

const keptCheckpoints = 3;

export function parseDetail(view: ReportView, detail: CommitDetail): CommitDetail {
    const entry = ledgerSchema.parse(detail.entry);
    if (entry.seq !== view.revision) throw new Error('Mismatched ledger entry');
    const checkpoint = detail.checkpoint && checkpointSchema.parse(detail.checkpoint);
    if (
        checkpoint &&
        (checkpoint.serviceId !== view.serviceId ||
            checkpoint.runId !== view.runId ||
            checkpoint.seq !== view.revision)
    ) {
        throw new Error('Mismatched checkpoint');
    }
    return {
        entry,
        fence: detail.fence,
        ...(detail.lease && { lease: leaseSchema.parse(detail.lease) }),
        ...(checkpoint && { checkpoint }),
    };
}

function saveControl(db: DatabaseSync, view: ReportView): void {
    const { run, serviceId, runId } = view;
    const status = run.lifecycle?.status ?? (run.stopReason === null ? 'Running' : 'Finished');
    // Reservations are counted before the commit, so an older snapshot must not lower them.
    db.prepare(
        `INSERT INTO run_control VALUES(?,?,?,?,?,?) ON CONFLICT DO UPDATE SET
        status=excluded.status,attempts=MAX(attempts,excluded.attempts),
        ai_calls=MAX(ai_calls,excluded.ai_calls),active_ms=MAX(active_ms,excluded.active_ms)`
    ).run(serviceId, runId, status, run.used, run.aiCalls, run.lifecycle?.activeMs ?? 0);
}

function saveCheckpoint(db: DatabaseSync, ref: RunRef, item: CommitDetail['checkpoint']): void {
    if (!item) return;
    const scope = [ref.serviceId, ref.runId];
    db.prepare('INSERT INTO checkpoint VALUES(?,?,?,?,?)').run(
        ...scope,
        item.seq,
        JSON.stringify(item),
        item.sha256
    );
    db.prepare(
        `DELETE FROM checkpoint WHERE service_id=? AND run_id=? AND seq NOT IN
        (SELECT seq FROM checkpoint WHERE service_id=? AND run_id=? ORDER BY seq DESC LIMIT ?)`
    ).run(...scope, ...scope, keptCheckpoints);
}

function settles(entry: LedgerEntry, taskKey: string): boolean {
    return entry.changes.some(
        (change) => 'settles' in change && change.settles?.taskKey === taskKey
    );
}

export function saveJournal(db: DatabaseSync, view: ReportView, detail: CommitDetail): void {
    const { entry, lease, checkpoint } = detail;
    saveControl(db, view);
    db.prepare('INSERT INTO ledger VALUES(?,?,?,?)').run(
        view.serviceId,
        view.runId,
        entry.seq,
        JSON.stringify(entry)
    );
    saveCheckpoint(db, view, checkpoint);
    if (lease && settles(entry, lease.taskKey)) releaseTask(db, view, lease);
}

function readEnvelope(row: Row): unknown {
    const content = readText(row, 'payload');
    try {
        return JSON.parse(content);
    } catch {
        return content;
    }
}

function readLedger(db: DatabaseSync, ref: RunRef): readonly LedgerEntry[] {
    const rows = db
        .prepare('SELECT seq,payload FROM ledger WHERE service_id=? AND run_id=? ORDER BY seq')
        .all(ref.serviceId, ref.runId);
    return rows.map((row, index) => {
        const entry = ledgerSchema.parse(readJson(row, 'payload'));
        // Replay across a gap would silently produce a different run.
        if (entry.seq !== row['seq'] || entry.seq !== index + 1) {
            throw new Error('Incomplete ledger');
        }
        return entry;
    });
}

function readCounters(db: DatabaseSync, ref: RunRef): Pick<RunHistory, 'attempts' | 'aiCalls'> {
    const scope = [ref.serviceId, ref.runId];
    const control = db
        .prepare('SELECT attempts,ai_calls FROM run_control WHERE service_id=? AND run_id=?')
        .get(...scope);
    // Runs without a control row only have their snapshot.
    const row =
        control ??
        db
            .prepare(
                `SELECT json_extract(snapshot,'$.run.used') AS attempts,
            json_extract(snapshot,'$.run.aiCalls') AS ai_calls FROM run WHERE service_id=? AND id=?`
            )
            .get(...scope);
    if (!row) throw new Error('Run not found');
    return { attempts: readNumber(row, 'attempts'), aiCalls: readNumber(row, 'ai_calls') };
}

export function readHistory(db: DatabaseSync, ref: RunRef): RunHistory {
    const scope = [ref.serviceId, ref.runId];
    const { revision } = findRun(db, ref);
    const entries = readLedger(db, ref);
    if (entries.length > 0 && entries.length !== revision) throw new Error('Incomplete ledger');
    const checkpoints = db
        .prepare('SELECT payload FROM checkpoint WHERE service_id=? AND run_id=? ORDER BY seq DESC')
        .all(...scope);
    const unsettled = db
        .prepare(
            `SELECT payload FROM attempt WHERE service_id=? AND run_id=?
        AND status IN ('Reserved','Dispatching') ORDER BY rowid`
        )
        .all(...scope);
    return {
        revision,
        entries,
        checkpoints: checkpoints.map((row) => readEnvelope(row)),
        unsettled: unsettled.map((row) => attemptSchema.parse(readJson(row, 'payload'))),
        ...readCounters(db, ref),
    };
}

export function countAttempt(db: DatabaseSync, ref: RunRef): void {
    db.prepare('UPDATE run_control SET attempts=attempts+1 WHERE service_id=? AND run_id=?').run(
        ref.serviceId,
        ref.runId
    );
}

export function countAiCalls(db: DatabaseSync, ref: RunRef, aiCalls: number): void {
    db.prepare(
        'UPDATE run_control SET ai_calls=MAX(ai_calls,?) WHERE service_id=? AND run_id=?'
    ).run(aiCalls, ref.serviceId, ref.runId);
}

export function submitCommand(
    db: DatabaseSync,
    ref: RunRef,
    command: RunCommand,
    at: number
): void {
    requireResumable(db, ref);
    db.prepare(
        'INSERT INTO run_command(service_id,run_id,payload,submitted_at) VALUES(?,?,?,?)'
    ).run(ref.serviceId, ref.runId, JSON.stringify(commandSchema.parse(command)), at);
}

export function drainCommands(db: DatabaseSync, ref: RunRef): readonly RunCommand[] {
    const scope = [ref.serviceId, ref.runId];
    const rows = db
        .prepare(
            `SELECT payload FROM run_command
        WHERE service_id=? AND run_id=? AND handled_at IS NULL ORDER BY id`
        )
        .all(...scope);
    if (rows.length > 0) {
        db.prepare(
            `UPDATE run_command SET handled_at=?
            WHERE service_id=? AND run_id=? AND handled_at IS NULL`
        ).run(Date.now(), ...scope);
    }
    return rows.map((row) => commandSchema.parse(readJson(row, 'payload')));
}
