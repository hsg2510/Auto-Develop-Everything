// Runs in its own process for ownership tests. Arguments: store folder, owner id, mode.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { SQLiteRunStoreAdapter } from '../index.js';
import { lease } from './views.js';

const [root = '', ownerId = '', mode = ''] = process.argv.slice(2);
const ref = { serviceId: 'alpha', runId: 'trial' };
const store = new SQLiteRunStoreAdapter(root);

function acquire(now: number): { epoch: number } | { error: string } {
    try {
        return { epoch: store.acquire(ref, { ownerId, now, leaseUntil: now + 10_000 }).epoch };
    } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
    }
}

// Owns the run, then stops responding in the middle of a write transaction.
function hang(): void {
    const fence = store.acquire(ref, { ownerId, now: 0, leaseUntil: 10_000 });
    store.claim(ref, lease('task', 'w1', 1), fence);
    store.submit(ref, { type: 'pause' }, 5);
    const db = new DatabaseSync(path.join(root, 'ade.sqlite'));
    db.exec('BEGIN IMMEDIATE; UPDATE run SET revision=99; DELETE FROM ledger; DELETE FROM outbox;');
}

process.on('message', (now) => {
    process.send?.(acquire(Number(now)));
});
if (mode === 'hang') hang();
process.send?.('ready');
