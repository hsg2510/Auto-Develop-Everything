import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { ReportView } from '@ade/contracts';

// Open requests and created records are obligations. A view that forgets one is refused.
function requireAll(rows: StatementSync, view: ReportView, expected: number): void {
    if (rows.get(view.serviceId, view.runId)?.['n'] !== expected) {
        throw new Error('History conflict');
    }
}

function saveInterventions(db: DatabaseSync, view: ReportView): void {
    const records = view.autonomy?.interventions ?? [];
    const write = db.prepare(
        `INSERT INTO intervention VALUES(?,?,?,?,?,?) ON CONFLICT DO UPDATE
        SET status=excluded.status,payload=excluded.payload
        WHERE service_id=excluded.service_id AND run_id=excluded.run_id`
    );
    for (const item of records) {
        const { id, serviceId, runId, kind, status } = item;
        const saved = write.run(id, serviceId, runId, kind, status, JSON.stringify(item));
        if (saved.changes !== 1) throw new Error('Request belongs to another run');
    }
    const count = db.prepare(
        'SELECT COUNT(*) AS n FROM intervention WHERE service_id=? AND run_id=?'
    );
    requireAll(count, view, records.length);
}

function saveResources(db: DatabaseSync, view: ReportView): void {
    const records = view.autonomy?.resources ?? [];
    const write = db.prepare(
        `INSERT INTO owned_resource VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(service_id,run_id,id) DO UPDATE
        SET cleanup=excluded.cleanup,payload=excluded.payload
        WHERE marker=excluded.marker AND attempt_id=excluded.attempt_id`
    );
    for (const item of records) {
        const { id, serviceId, runId, marker, attemptId, cleanup } = item;
        const json = JSON.stringify(item);
        const saved = write.run(serviceId, runId, id, marker, attemptId, cleanup.status, json);
        if (saved.changes !== 1) throw new Error('History conflict');
    }
    const count = db.prepare(
        'SELECT COUNT(*) AS n FROM owned_resource WHERE service_id=? AND run_id=?'
    );
    requireAll(count, view, records.length);
}

// Only the opaque reference is stored. Cookies and tokens stay in the session vault.
function saveSessions(db: DatabaseSync, view: ReportView): void {
    db.prepare('DELETE FROM session_ref WHERE service_id=? AND run_id=?').run(
        view.serviceId,
        view.runId
    );
    const write = db.prepare('INSERT INTO session_ref VALUES(?,?,?,?,?,?,?)');
    for (const { id, role, account, status, expiresAt } of view.autonomy?.sessions ?? []) {
        write.run(view.serviceId, view.runId, id, role, account, status, expiresAt);
    }
}

export function saveAutonomy(db: DatabaseSync, view: ReportView): void {
    saveInterventions(db, view);
    saveResources(db, view);
    saveSessions(db, view);
}
