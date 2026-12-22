import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { reportSchema } from '@ade/contracts';
import { SQLiteRunStoreAdapter } from './index.js';
import { contender } from './testing/processes.js';
import { attempt, RunFactory } from './testing/views.js';

const recorded = readFileSync(new URL('testing/v1.sql', import.meta.url), 'utf8');
const serviceId = 'svc-afcdf80dab759bbfd9f5';
const runId = 'run-4f879dbc-e3b7-47d0-98b7-20a0140ecae1';
const oldTables =
    'service run outbox ui_state feature feature_revision feature_relation evidence attempt transition claim claim_evidence scenario task'.split(
        ' '
    );

let root: string;
let file: string;
beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'ade-migration-'));
    file = path.join(root, 'ade.sqlite');
});
afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

function raw<T>(work: (db: DatabaseSync) => T, target = file): T {
    const db = new DatabaseSync(target);
    try {
        return work(db);
    } finally {
        db.close();
    }
}
function open<T>(work: (store: SQLiteRunStoreAdapter) => T): T {
    const store = new SQLiteRunStoreAdapter(root);
    try {
        return work(store);
    } finally {
        store.close();
    }
}
function upgrade(): void {
    new SQLiteRunStoreAdapter(root).close();
}
function rows(db: DatabaseSync): unknown {
    const columns = {
        attempt: 'rowid,service_id,run_id,id,action_id,from_state,feature_id,status,payload',
    };
    return oldTables.map((table) =>
        db
            .prepare(`SELECT ${table === 'attempt' ? columns.attempt : '*'} FROM ${table}`)
            .all()
            .map((row) => ({ ...row }))
    );
}
function schema(db: DatabaseSync): unknown {
    return db
        .prepare('SELECT type,name,sql FROM sqlite_master ORDER BY name')
        .all()
        .map((row) => ({ ...row }));
}
function version(db: DatabaseSync): unknown {
    return db.prepare('PRAGMA user_version').get()?.['user_version'];
}

// An interrupted run with a dispatched attempt, a transition and a claim about an attempt.
const interrupted = `
INSERT INTO run SELECT service_id,'cut',revision,scope,0,
    json_set(replace(snapshot,'${runId}','cut'),'$.run.stopReason',NULL) FROM run;
INSERT INTO ui_state SELECT service_id,'cut',id,template,payload FROM ui_state;
INSERT INTO feature SELECT service_id,'cut',id,payload FROM feature;
INSERT INTO attempt SELECT service_id,'cut','done','open',s.id,NULL,'Observed','{}' FROM ui_state s
    WHERE run_id='cut';
INSERT INTO attempt SELECT service_id,'cut',id,'seed',NULL,NULL,'Dispatching',
    json_set(payload,'$.status','Dispatching') FROM attempt WHERE run_id='${runId}';
INSERT INTO transition SELECT service_id,'cut','edge','done',id,id,'{}' FROM ui_state
    WHERE run_id='cut';
INSERT INTO claim SELECT service_id,'cut',id,'clue','done','{}' FROM feature WHERE run_id='cut';
`;
function legacy(extra = ''): void {
    raw((db) => {
        db.exec('PRAGMA journal_mode=WAL');
        db.exec(recorded);
        db.exec(extra);
    });
}

describe('migration from version 1', () => {
    it('keeps every row, backs the file up once and reports old runs unchanged', async () => {
        legacy(interrupted);
        const before = raw(rows);
        const report = raw((db) => db.prepare('SELECT snapshot FROM run WHERE id=?').get(runId))?.[
            'snapshot'
        ];
        open((store) => {
            expect(store.load(serviceId, runId)).toEqual(
                reportSchema.parse(JSON.parse(String(report)))
            );
            expect(JSON.stringify(store.load(serviceId, runId))).toBe(report);
            expect(store.events(serviceId, runId)).toHaveLength(3);
            expect(store.locate(runId)).toEqual({
                serviceId,
                runId,
                revision: 3,
                status: 'Finished',
                owner: null,
                epoch: 0,
            });
            expect(store.locate('cut')).toMatchObject({ status: 'Unsupported', owner: null });
            expect(store.history({ serviceId, runId: 'cut' })).toMatchObject({
                entries: [],
                checkpoints: [],
                unsettled: [{ status: 'Dispatching', kind: 'seed' }],
                attempts: 1,
                aiCalls: 0,
            });
            const claim = { ownerId: 'a', now: 1, leaseUntil: 2 };
            expect(() => store.acquire({ serviceId, runId: 'cut' }, claim)).toThrow(/resumed/);
            expect(() => store.acquire({ serviceId, runId }, claim)).toThrow(/finished/);
        });
        raw((db) => {
            expect(rows(db)).toEqual(before);
            expect(version(db)).toBe(2);
            expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
            expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
            expect(db.prepare('SELECT DISTINCT worker_id,lease_epoch FROM attempt').all()).toEqual([
                { worker_id: 'main', lease_epoch: null },
            ]);
            for (const table of ['run_control', 'run_owner', 'ledger', 'intervention']) {
                expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
            }
            db.exec('PRAGMA foreign_keys=ON');
            // The rebuilt table is still the one that transitions and claims refer to.
            expect(() => {
                db.exec("DELETE FROM attempt WHERE id='done'");
            }).toThrow(/foreign key/i);
        });
        const copy = path.join(root, 'ade.v1.sqlite');
        raw((db) => {
            expect(version(db)).toBe(1);
            expect(rows(db)).toEqual(before);
        }, copy);
        const { mtimeMs } = await stat(copy);
        upgrade();
        const later = await stat(copy);
        expect(later.mtimeMs).toBe(mtimeMs);
        const names = await readdir(root);
        expect(names.filter((name) => name.endsWith('.tmp'))).toEqual([]);
    });

    it('creates the same schema for a new file and an upgraded file, without an empty backup', () => {
        raw((db) => {
            db.exec(recorded.replaceAll(/^INSERT INTO .*$/gmu, ''));
        });
        upgrade();
        expect(existsSync(path.join(root, 'ade.v1.sqlite'))).toBe(false);
        const upgraded = raw(schema);
        const fresh = path.join(root, 'fresh');
        new SQLiteRunStoreAdapter(fresh).close();
        expect(raw(schema, path.join(fresh, 'ade.sqlite'))).toEqual(upgraded);
    });

    it.each([
        ['a script error', 'CREATE TABLE session_ref(x);', 'DROP TABLE session_ref;', /exists/],
        [
            'a broken reference',
            "PRAGMA foreign_keys=OFF; INSERT INTO claim VALUES('x','x','x','x','x','{}');",
            "DELETE FROM claim WHERE service_id='x';",
            /broken reference/,
        ],
    ])('leaves the old file untouched after %s and succeeds later', (_, fault, repair, reason) => {
        legacy(interrupted + fault);
        const before = raw((db) => [version(db), schema(db), rows(db)]);
        expect(() => new SQLiteRunStoreAdapter(root)).toThrow(reason);
        expect(() => new SQLiteRunStoreAdapter(root)).toThrow(reason);
        expect(raw((db) => [version(db), schema(db), rows(db)])).toEqual(before);
        raw((db) => {
            // The old release can still settle its attempt and write.
            db.exec("UPDATE attempt SET status='Unknown' WHERE status='Dispatching'");
            db.exec(repair);
        });
        open((store) => {
            expect(store.load(serviceId, runId).revision).toBe(3);
        });
        expect(raw(version)).toBe(2);
    });

    it.each(['an old file', 'a new file'])(
        'lets several processes open %s at once',
        async (kind) => {
            if (kind === 'an old file') legacy(interrupted);
            const before = existsSync(file) ? raw(rows) : undefined;
            const names = ['a', 'b', 'c', 'd', 'e'];
            const opened = await Promise.all(names.map(async (name) => contender(root, name)));
            for (const child of opened) child.kill('SIGKILL');
            expect(raw(version)).toBe(2);
            if (before !== undefined) expect(raw(rows)).toEqual(before);
        }
    );

    it('never replaces an existing backup', () => {
        legacy();
        raw(
            (db) => {
                db.exec('CREATE TABLE mine(x); PRAGMA user_version=1;');
            },
            path.join(root, 'ade.v1.sqlite')
        );
        upgrade();
        raw(
            (db) => {
                expect(db.prepare('SELECT name FROM sqlite_master').all()).toEqual([
                    { name: 'mine' },
                ]);
            },
            path.join(root, 'ade.v1.sqlite')
        );
    });

    it.each([3, -1])('refuses version %i without changing the file', (unknown) => {
        raw((db) => {
            db.exec(`CREATE TABLE later(x); PRAGMA user_version=${String(unknown)};`);
        });
        const before = readFileSync(file);
        expect(() => new SQLiteRunStoreAdapter(root)).toThrow('Unsupported database version');
        expect(readFileSync(file).equals(before)).toBe(true);
    });

    it('keeps one attempt in flight for writers that do not name a worker', () => {
        const run = new RunFactory();
        open((store) => {
            store.commit(0, run.view(1), run.event(1));
            store.reserve('alpha', 'trial', 1, attempt('a', { status: 'Dispatching' }));
            expect(() => {
                store.reserve('alpha', 'trial', 1, attempt('b'));
            }).toThrow(/unique/i);
            expect(store.locate('trial')).toMatchObject({ status: 'Unsupported', epoch: 0 });
        });
    });
});
