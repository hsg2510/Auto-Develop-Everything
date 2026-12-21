import type { DatabaseSync } from 'node:sqlite';
import type { Attempt, ReportView } from '@ade/contracts';

// Only newly observed facts are inserted. Compare the committed prefix so a
// later report cannot silently remove or rewrite prior attempts and evidence.
function appended<T>(
    db: DatabaseSync,
    view: ReportView,
    table: 'evidence' | 'transition' | 'attempt',
    records: readonly T[]
): readonly T[] {
    const where = table === 'attempt' ? "AND status <> 'Dispatching'" : '';
    const rows = db
        .prepare(
            `SELECT payload FROM ${table} WHERE service_id=? AND run_id=? ${where}
        ORDER BY rowid`
        )
        .iterate(view.serviceId, view.runId);
    let cursor = 0;
    for (const row of rows) {
        if (row['payload'] !== JSON.stringify(records[cursor])) throw new Error('History conflict');
        cursor++;
    }
    return records.slice(cursor);
}

function saveStates(db: DatabaseSync, view: ReportView): void {
    const write = db.prepare(`INSERT INTO ui_state VALUES(?,?,?,?,?)
        ON CONFLICT DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload`);
    for (const state of view.states) {
        write.run(view.serviceId, view.runId, state.id, state.template, JSON.stringify(state));
    }
    const evidence = db.prepare('INSERT INTO evidence VALUES(?,?,?,?,?,?)');
    for (const item of appended(db, view, 'evidence', view.evidence)) {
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

function saveFeatures(db: DatabaseSync, view: ReportView): void {
    const { serviceId, runId } = view;
    const write = db.prepare(`INSERT INTO feature VALUES(?,?,?,?)
        ON CONFLICT DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload`);
    const revision = db.prepare('INSERT INTO feature_revision VALUES(?,?,?,?,?)');
    for (const feature of view.features) {
        const json = JSON.stringify(feature);
        const result = write.run(serviceId, runId, feature.id, json);
        if (result.changes === 1) revision.run(serviceId, runId, feature.id, view.revision, json);
    }
    db.prepare('DELETE FROM feature_relation WHERE service_id=? AND run_id=?').run(
        serviceId,
        runId
    );
    const edge = db.prepare('INSERT INTO feature_relation VALUES(?,?,?,?,?,?)');
    for (const { from, to, kind, basis } of view.relations) {
        edge.run(serviceId, runId, from, to, kind, basis);
    }
}

function saveClaims(db: DatabaseSync, view: ReportView): void {
    const scope = [view.serviceId, view.runId];
    const write = db.prepare(`INSERT INTO claim VALUES(?,?,?,?,?,?)
        ON CONFLICT DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload`);
    const link = db.prepare('INSERT INTO claim_evidence VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING');
    for (const feature of view.features) {
        for (const claim of feature.claims) {
            write.run(...scope, feature.id, claim.id, claim.attemptId, JSON.stringify(claim));
            for (const id of claim.evidenceIds) {
                link.run(...scope, feature.id, claim.id, id);
            }
        }
    }
}

export function insertDispatch(
    db: DatabaseSync,
    service: string,
    run: string,
    attempt: Attempt
): void {
    const { id, actionId, from, featureId, status } = attempt;
    if (status !== 'Dispatching') throw new Error('Invalid reservation status');
    db.prepare('INSERT INTO attempt VALUES(?,?,?,?,?,?,?,?)').run(
        service,
        run,
        id,
        actionId,
        from,
        featureId,
        status,
        JSON.stringify(attempt)
    );
}

function checkDispatch(db: DatabaseSync, view: ReportView): void {
    const scope = [view.serviceId, view.runId];
    const dispatch = db
        .prepare(
            `SELECT id FROM attempt
        WHERE service_id=? AND run_id=? AND status='Dispatching'`
        )
        .get(...scope);
    if (dispatch && !view.attempts.some((item) => item.id === dispatch['id'])) {
        throw new Error('Outstanding dispatch');
    }
}
function saveAttempts(db: DatabaseSync, view: ReportView): void {
    checkDispatch(db, view);
    const scope = [view.serviceId, view.runId];
    const finish = db.prepare(`UPDATE attempt SET status=?,payload=?
        WHERE service_id=? AND run_id=? AND id=? AND action_id=? AND from_state IS ?
        AND feature_id IS ? AND status='Dispatching' AND json_extract(payload,'$.kind')=? AND json_extract(payload,'$.effect')=? AND json_extract(payload,'$.startedAt')=?`);
    for (const item of appended(db, view, 'attempt', view.attempts)) {
        const { id, actionId, from, featureId, status } = item;
        const json = JSON.stringify(item);
        if (status === 'Dispatching') throw new Error('Attempt is not final');
        const updated = finish.run(
            status,
            json,
            ...scope,
            id,
            actionId,
            from,
            featureId,
            item.kind,
            item.effect,
            item.startedAt
        );
        if (updated.changes !== 1) throw new Error('Missing or conflicting reservation');
    }
}

function savePaths(db: DatabaseSync, view: ReportView): void {
    const scope = [view.serviceId, view.runId];
    const path = db.prepare('INSERT INTO transition VALUES(?,?,?,?,?,?,?)');
    for (const edge of appended(db, view, 'transition', view.transitions)) {
        path.run(...scope, edge.id, edge.attemptId, edge.from, edge.to, JSON.stringify(edge));
    }
    const scenario = db.prepare(`INSERT INTO scenario VALUES(?,?,?,?,?)
        ON CONFLICT DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload`);
    for (const flow of view.scenarios) {
        scenario.run(...scope, flow.id, flow.stateId, JSON.stringify(flow));
    }
    db.prepare('DELETE FROM task WHERE service_id=? AND run_id=?').run(...scope);
    const task = db.prepare('INSERT INTO task VALUES(?,?,?,?,?)');
    for (const entry of view.pending)
        task.run(...scope, entry.stateId, entry.actionId, entry.reason);
}

export function project(db: DatabaseSync, view: ReportView): void {
    saveStates(db, view);
    saveFeatures(db, view);
    saveAttempts(db, view);
    saveClaims(db, view);
    savePaths(db, view);
}
