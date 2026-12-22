import type { DatabaseSync } from 'node:sqlite';
import { leaseSchema, runStatusSchema, type Lease } from '@ade/contracts';
import type { Fence, OwnerClaim, RunOverview, RunRef } from '@ade/ports';
import { findRun, readNumber, readText, type Row } from './rows.js';

function findOwner(db: DatabaseSync, ref: RunRef): Row | undefined {
    return db
        .prepare('SELECT * FROM run_owner WHERE service_id=? AND run_id=?')
        .get(ref.serviceId, ref.runId);
}

/** An owned run needs its current fence. A run without an owner accepts only unfenced writers. */
export function requireOwner(db: DatabaseSync, ref: RunRef, fence?: Fence): void {
    const owner = findOwner(db, ref);
    if (!owner && !fence) return;
    if (
        !owner ||
        !fence ||
        owner['relinquished'] !== 0 ||
        owner['owner_id'] !== fence.ownerId ||
        owner['epoch'] !== fence.epoch
    ) {
        throw new Error('Run ownership lost');
    }
}

export function requireActive(db: DatabaseSync, ref: RunRef, revision: number): void {
    const row = db
        .prepare('SELECT revision,stopped FROM run WHERE service_id=? AND id=?')
        .get(ref.serviceId, ref.runId);
    if (row?.['revision'] !== revision || row['stopped'] !== 0) {
        throw new Error('Stale revision or inactive run');
    }
}

// Only runs with a complete ledger have a control row. Older runs can be reported, not continued.
export function requireResumable(db: DatabaseSync, ref: RunRef): void {
    if (findRun(db, ref).stopped) throw new Error('Run is finished');
    const control = db
        .prepare('SELECT 1 FROM run_control WHERE service_id=? AND run_id=?')
        .get(ref.serviceId, ref.runId);
    if (!control) throw new Error('Run cannot be resumed');
}

export function saveOwner(db: DatabaseSync, ref: RunRef, fence: Fence, leaseUntil: number): void {
    db.prepare(
        `INSERT INTO run_owner VALUES(?,?,?,?,?,0)
        ON CONFLICT DO UPDATE SET owner_id=excluded.owner_id,epoch=excluded.epoch,
        lease_until=excluded.lease_until,relinquished=0`
    ).run(ref.serviceId, ref.runId, fence.ownerId, fence.epoch, leaseUntil);
}

export function acquireRun(db: DatabaseSync, ref: RunRef, claim: OwnerClaim): Fence {
    requireResumable(db, ref);
    const owner = findOwner(db, ref);
    if (
        owner?.['relinquished'] === 0 &&
        readNumber(owner, 'lease_until') > claim.now &&
        owner['owner_id'] !== claim.evict
    ) {
        throw new Error('Run is already active');
    }
    const fence = {
        ownerId: claim.ownerId,
        epoch: owner ? readNumber(owner, 'epoch') + 1 : 1,
    };
    saveOwner(db, ref, fence, claim.leaseUntil);
    db.prepare('DELETE FROM work_lease WHERE service_id=? AND run_id=?').run(
        ref.serviceId,
        ref.runId
    );
    return fence;
}

// A process that already lost the run has nothing left to give up.
export function relinquishRun(db: DatabaseSync, ref: RunRef, fence: Fence): void {
    db.prepare(
        `UPDATE run_owner SET relinquished=1
        WHERE service_id=? AND run_id=? AND owner_id=? AND epoch=?`
    ).run(ref.serviceId, ref.runId, fence.ownerId, fence.epoch);
}

export function claimTask(db: DatabaseSync, ref: RunRef, input: Lease): void {
    const lease = leaseSchema.parse(input);
    const result = db
        .prepare(
            `INSERT INTO work_lease VALUES(?,?,?,?,?,?,?)
        ON CONFLICT DO UPDATE SET worker_id=excluded.worker_id,epoch=excluded.epoch,
            granted_at=excluded.granted_at,lease_until=excluded.lease_until
        WHERE (worker_id=excluded.worker_id AND epoch=excluded.epoch)
            OR (epoch<excluded.epoch AND lease_until<=excluded.granted_at)`
        )
        .run(
            ref.serviceId,
            ref.runId,
            lease.taskKey,
            lease.workerId,
            lease.epoch,
            lease.grantedAt,
            lease.leaseUntil
        );
    if (result.changes !== 1) throw new Error('Task already leased');
}

/** Returns false when the lease is no longer the stored one. */
export function releaseTask(db: DatabaseSync, ref: RunRef, lease: Lease): boolean {
    const result = db
        .prepare(
            `DELETE FROM work_lease
        WHERE service_id=? AND run_id=? AND task_key=? AND worker_id=? AND epoch=?`
        )
        .run(ref.serviceId, ref.runId, lease.taskKey, lease.workerId, lease.epoch);
    return result.changes === 1;
}

export function requireLease(db: DatabaseSync, ref: RunRef, lease: Lease): void {
    const row = db
        .prepare(
            `SELECT 1 FROM work_lease
        WHERE service_id=? AND run_id=? AND task_key=? AND worker_id=? AND epoch=?`
        )
        .get(ref.serviceId, ref.runId, lease.taskKey, lease.workerId, lease.epoch);
    if (!row) throw new Error('Stale lease');
}

/** Status and owner of runs, to be narrowed by a condition. */
export const overview = `SELECT r.service_id,r.id,r.revision,r.stopped,c.status,
    o.owner_id,o.epoch,o.lease_until,o.relinquished
    FROM run r LEFT JOIN run_control c ON c.service_id=r.service_id AND c.run_id=r.id
    LEFT JOIN run_owner o ON o.service_id=r.service_id AND o.run_id=r.id`;

export function describe(row: Row): RunOverview {
    const idle = row['status'] === null ? 'Unsupported' : runStatusSchema.parse(row['status']);
    return {
        serviceId: readText(row, 'service_id'),
        runId: readText(row, 'id'),
        revision: readNumber(row, 'revision'),
        status: row['stopped'] === 0 ? idle : 'Finished',
        owner:
            row['relinquished'] === 0
                ? { id: readText(row, 'owner_id'), leaseUntil: readNumber(row, 'lease_until') }
                : null,
        epoch: row['epoch'] === null ? 0 : readNumber(row, 'epoch'),
    };
}

export function locateRun(db: DatabaseSync, runId: string): RunOverview {
    const [row, other] = db.prepare(`${overview} WHERE r.id=? LIMIT 2`).all(runId);
    if (!row) throw new Error('Run not found');
    if (other) throw new Error('Ambiguous run');
    return describe(row);
}

export function locateRequest(db: DatabaseSync, requestId: string): RunOverview {
    const row = db
        .prepare(
            `${overview} JOIN intervention i ON i.service_id=r.service_id AND i.run_id=r.id
        WHERE i.request_id=?`
        )
        .get(requestId);
    if (!row) throw new Error('Request not found');
    return describe(row);
}
