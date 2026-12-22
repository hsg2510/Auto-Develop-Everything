// Loaded into the real CLI with `node --import`. It ends the process without any cleanup,
// as a power loss would, at one exact step of storing the first record a member creates.
import { DatabaseSync } from 'node:sqlite';

const point = process.env['ADE_TEST_CRASH'];
const latest = `SELECT status FROM attempt WHERE rowid=(SELECT max(rowid) FROM attempt)
    AND json_extract(payload,'$.effect')='create' AND json_extract(payload,'$.role')='member'`;
const execute = Reflect.get(DatabaseSync.prototype, 'exec');
const prepare = Reflect.get(DatabaseSync.prototype, 'prepare');

function creating(db: DatabaseSync, status: string): boolean {
    return prepare.call(db, latest).get()?.['status'] === status;
}
function die(): void {
    process.kill(process.pid, 'SIGKILL');
}
DatabaseSync.prototype.exec = function (this: DatabaseSync, sql: string): void {
    execute.call(this, sql);
    if (sql !== 'COMMIT') return;
    if (point === 'reserved' && creating(this, 'Reserved')) die();
    if (point === 'dispatching' && creating(this, 'Dispatching')) die();
};
DatabaseSync.prototype.prepare = function (this: DatabaseSync, sql: string) {
    // The browser has acted and the evidence is on disk. The transaction is still open.
    if (
        point === 'acted' &&
        sql.startsWith('INSERT INTO evidence') &&
        creating(this, 'Dispatching')
    )
        die();
    return prepare.call(this, sql);
};
