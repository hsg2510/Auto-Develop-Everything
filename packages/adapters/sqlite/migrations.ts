import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, linkSync, openSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { versions } from './schema.js';

export function transaction<T>(
    db: DatabaseSync,
    work: () => T,
    mode: 'IMMEDIATE' | 'DEFERRED' = 'IMMEDIATE'
): T {
    db.exec(`BEGIN ${mode}`);
    try {
        const result = work();
        db.exec('COMMIT');
        return result;
    } catch (error) {
        // Some failures, such as a full disk, have already rolled the transaction back.
        if (db.isTransaction) db.exec('ROLLBACK');
        throw error;
    }
}

function supportedVersion(db: DatabaseSync): number {
    const version = db.prepare('PRAGMA user_version').get()?.['user_version'];
    if (typeof version !== 'number' || version < 0 || version > versions.length) {
        throw new Error('Unsupported database version');
    }
    return version;
}

const locked = 5;

// SQLite reports a lock at once, without waiting, when several processes create the same file.
function enableWal(db: DatabaseSync): void {
    const pause = new Int32Array(new SharedArrayBuffer(4));
    for (let attempt = 1; ; attempt++) {
        try {
            db.exec('PRAGMA journal_mode=WAL');
            return;
        } catch (error) {
            const code = error instanceof Error && 'errcode' in error ? error.errcode : undefined;
            if (code !== locked || attempt === 100) throw error;
            Atomics.wait(pause, 0, 0, 30);
        }
    }
}

function flush(file: string): void {
    const handle = openSync(file, 'r+');
    try {
        fsyncSync(handle);
    } finally {
        closeSync(handle);
    }
}

function backup(db: DatabaseSync, file: string, version: number): void {
    const { dir, name, ext } = path.parse(file);
    const target = path.join(dir, `${name}.v${String(version)}${ext}`);
    if (existsSync(target)) return;
    const draft = `${target}.${randomUUID()}.tmp`;
    try {
        db.prepare('VACUUM INTO ?').run(draft);
        flush(draft);
        // Unlike a rename, a link never replaces a backup that another process just made.
        linkSync(draft, target);
    } catch (error) {
        if (!existsSync(target)) throw error;
    } finally {
        rmSync(draft, { force: true });
    }
}

function upgrade(db: DatabaseSync): void {
    // SQLite ignores this switch inside a transaction, and dropping a referenced table needs it.
    db.exec('PRAGMA foreign_keys=OFF');
    transaction(db, () => {
        // Another process may have upgraded the file while this one waited for the lock.
        for (const script of versions.slice(supportedVersion(db))) db.exec(script);
        if (db.prepare('PRAGMA foreign_key_check').get()) {
            throw new Error('Migration left a broken reference');
        }
        db.exec(`PRAGMA user_version=${String(versions.length)}`);
    });
}

export function migrate(db: DatabaseSync, file: string): void {
    db.exec('PRAGMA busy_timeout=3000');
    const version = supportedVersion(db);
    enableWal(db);
    if (version < versions.length) {
        if (version > 0 && db.prepare('SELECT 1 FROM run LIMIT 1').get()) backup(db, file, version);
        upgrade(db);
    }
    db.exec('PRAGMA foreign_keys=ON');
}
