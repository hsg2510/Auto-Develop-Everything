import type { DatabaseSync } from 'node:sqlite';
import { attemptSchema, type Attempt, type FeatureRecord, type ReportView } from '@ade/contracts';
import type { RunRef } from '@ade/ports';
import { saveAutonomy } from './autonomy.js';
import { readJson } from './rows.js';

const inFlight = "status IN ('Reserved','Dispatching')";

// Returns the records that are not stored yet. Settled facts are immutable, so every stored row
// must still be present with the same content. Order is free: workers settle out of order.
function unseen<T extends { readonly id: string }>(
    db: DatabaseSync,
    view: ReportView,
    table: 'evidence' | 'transition' | 'attempt',
    records: readonly T[]
): readonly T[] {
    const settled = table === 'attempt' ? `AND NOT ${inFlight}` : '';
    const rows = db
        .prepare(`SELECT id,payload FROM ${table} WHERE service_id=? AND run_id=? ${settled}`)
        .all(view.serviceId, view.runId);
    const stored = new Map(rows.map((row) => [row['id'], row['payload']]));
    const fresh: T[] = [];
    let kept = 0;
    for (const record of records) {
        const payload = stored.get(record.id);
        if (payload === undefined) fresh.push(record);
        else if (payload === JSON.stringify(record)) kept++;
        else throw new Error('History conflict');
    }
    if (kept !== stored.size) throw new Error('History conflict');
    return fresh;
}

function saveStates(db: DatabaseSync, view: ReportView): void {
    const write = db.prepare(`INSERT INTO ui_state VALUES(?,?,?,?,?)
        ON CONFLICT DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload`);
    for (const state of view.states) {
        write.run(view.serviceId, view.runId, state.id, state.template, JSON.stringify(state));
    }
    const evidence = db.prepare('INSERT INTO evidence VALUES(?,?,?,?,?,?)');
    for (const item of unseen(db, view, 'evidence', view.evidence)) {
        evidence.run(
            view.serviceId,
            view.runId,
            item.id,
            item.path,
            item.sha256,
            JSON.stringify(item)
        );
    }
}

const collections = {
    feature_relation: ['source', 'target', 'kind', 'basis'],
    task: ['state_id', 'action_id', 'reason'],
} as const;

// Writes only the difference. Most commits leave nearly all of these rows unchanged.
function syncRows(
    db: DatabaseSync,
    view: ReportView,
    table: keyof typeof collections,
    records: readonly (readonly string[])[]
): void {
    const columns = collections[table];
    const scope = [view.serviceId, view.runId];
    const stored = new Map(
        db
            .prepare(`SELECT ${columns.join(',')} FROM ${table} WHERE service_id=? AND run_id=?`)
            .all(...scope)
            .map((row) => columns.map((column) => String(row[column])))
            .map((values) => [JSON.stringify(values), values])
    );
    const added = records.filter((values) => !stored.delete(JSON.stringify(values)));
    const match = columns.map((column) => `AND ${column}=?`).join(' ');
    const remove = db.prepare(`DELETE FROM ${table} WHERE service_id=? AND run_id=? ${match}`);
    for (const values of stored.values()) remove.run(...scope, ...values);
    const holders = columns.map(() => ',?').join('');
    const insert = db.prepare(`INSERT INTO ${table} VALUES(?,?${holders})`);
    for (const values of added) insert.run(...scope, ...values);
}

function saveFeatures(db: DatabaseSync, view: ReportView): readonly FeatureRecord[] {
    const { serviceId, runId } = view;
    const write = db.prepare(`INSERT INTO feature VALUES(?,?,?,?)
        ON CONFLICT DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload`);
    const revision = db.prepare('INSERT INTO feature_revision VALUES(?,?,?,?,?)');
    const changed: FeatureRecord[] = [];
    for (const feature of view.features) {
        const json = JSON.stringify(feature);
        if (write.run(serviceId, runId, feature.id, json).changes !== 1) continue;
        revision.run(serviceId, runId, feature.id, view.revision, json);
        changed.push(feature);
    }
    const edges = view.relations.map(({ from, to, kind, basis }) => [from, to, kind, basis]);
    syncRows(db, view, 'feature_relation', edges);
    return changed;
}

// Claims are part of the feature payload, so an unchanged feature has no new claims.
function saveClaims(db: DatabaseSync, view: ReportView, features: readonly FeatureRecord[]): void {
    const scope = [view.serviceId, view.runId];
    const write = db.prepare(`INSERT INTO claim VALUES(?,?,?,?,?,?)
        ON CONFLICT DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload`);
    const link = db.prepare('INSERT INTO claim_evidence VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING');
    for (const feature of features) {
        for (const claim of feature.claims) {
            write.run(...scope, feature.id, claim.id, claim.attemptId, JSON.stringify(claim));
            for (const id of claim.evidenceIds) {
                link.run(...scope, feature.id, claim.id, id);
            }
        }
    }
}

export function insertAttempt(db: DatabaseSync, ref: RunRef, attempt: Attempt): void {
    const { id, actionId, from, featureId, status } = attempt;
    if (status !== 'Reserved' && status !== 'Dispatching') {
        throw new Error('Invalid reservation status');
    }
    db.prepare('INSERT INTO attempt VALUES(?,?,?,?,?,?,?,?,?,?)').run(
        ref.serviceId,
        ref.runId,
        id,
        actionId,
        from,
        featureId,
        status,
        JSON.stringify(attempt),
        attempt.workerId ?? 'main',
        attempt.epoch ?? null
    );
}

export function markDispatching(db: DatabaseSync, ref: RunRef, attemptId: string): void {
    const result = db
        .prepare(
            `UPDATE attempt SET status='Dispatching',
        payload=json_set(payload,'$.status','Dispatching')
        WHERE service_id=? AND run_id=? AND id=? AND status='Reserved'`
        )
        .run(ref.serviceId, ref.runId, attemptId);
    if (result.changes !== 1) throw new Error('Attempt is not reserved');
}

// Other workers of an owned run may still be busy. Nothing may stay open once the run stops,
// because a stopped run accepts no further commits.
function checkOutstanding(db: DatabaseSync, view: ReportView, owned: boolean): void {
    if (owned && view.run.stopReason === null) return;
    const open = db
        .prepare(`SELECT id FROM attempt WHERE service_id=? AND run_id=? AND ${inFlight}`)
        .all(view.serviceId, view.runId);
    const settled = new Set(view.attempts.map((item) => item.id));
    if (open.some((row) => !settled.has(String(row['id'])))) {
        throw new Error('Outstanding dispatch');
    }
}

// Only the outcome may differ from the reservation. An observed effect needs a recorded dispatch.
function settlesReservation(reserved: Attempt, final: Attempt): boolean {
    const { status, reason, evidenceIds, local } = final;
    if (status === 'Observed' && reserved.status !== 'Dispatching') return false;
    // Only an observed result can show that nothing was sent.
    if (local === true && status !== 'Observed') return false;
    const outcome = { status, reason, evidenceIds, ...(local === true ? { local } : {}) };
    const expected = attemptSchema.parse({ ...reserved, ...outcome });
    return JSON.stringify(expected) === JSON.stringify(final);
}

function saveAttempts(db: DatabaseSync, view: ReportView, owned: boolean): void {
    checkOutstanding(db, view, owned);
    const scope = [view.serviceId, view.runId];
    const find = db.prepare(
        `SELECT payload FROM attempt WHERE service_id=? AND run_id=? AND id=? AND ${inFlight}`
    );
    const finish = db.prepare(
        'UPDATE attempt SET status=?,payload=? WHERE service_id=? AND run_id=? AND id=?'
    );
    for (const item of unseen(db, view, 'attempt', view.attempts)) {
        if (item.status === 'Reserved' || item.status === 'Dispatching') {
            throw new Error('Attempt is not final');
        }
        const row = find.get(...scope, item.id);
        if (!row || !settlesReservation(attemptSchema.parse(readJson(row, 'payload')), item)) {
            throw new Error('Missing or conflicting reservation');
        }
        finish.run(item.status, JSON.stringify(item), ...scope, item.id);
    }
}

function savePaths(db: DatabaseSync, view: ReportView): void {
    const scope = [view.serviceId, view.runId];
    const path = db.prepare('INSERT INTO transition VALUES(?,?,?,?,?,?,?)');
    for (const edge of unseen(db, view, 'transition', view.transitions)) {
        path.run(...scope, edge.id, edge.attemptId, edge.from, edge.to, JSON.stringify(edge));
    }
    const scenario = db.prepare(`INSERT INTO scenario VALUES(?,?,?,?,?)
        ON CONFLICT DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload`);
    for (const flow of view.scenarios) {
        scenario.run(...scope, flow.id, flow.stateId, JSON.stringify(flow));
    }
    const tasks = view.pending.map(({ stateId, actionId, reason }) => [stateId, actionId, reason]);
    syncRows(db, view, 'task', tasks);
}

export function project(db: DatabaseSync, view: ReportView, owned: boolean): void {
    saveStates(db, view);
    const changed = saveFeatures(db, view);
    saveAttempts(db, view, owned);
    saveClaims(db, view, changed);
    savePaths(db, view);
    saveAutonomy(db, view);
}
