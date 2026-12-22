import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import type { Attempt, LedgerChange, ReportView } from '@ade/contracts';
import type { CommitDetail } from '@ade/ports';
import { SQLiteRunStoreAdapter } from './index.js';
import { attempt, RunFactory, state } from './testing/views.js';

const run = new RunFactory();
const { ref } = run;
const fence = { ownerId: 'me', epoch: 1 };
let root: string;
let db: SQLiteRunStoreAdapter;
let raw: DatabaseSync;

beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'ade-recovery-'));
    db = new SQLiteRunStoreAdapter(root);
    raw = new DatabaseSync(path.join(root, 'ade.sqlite'));
    raw.exec('PRAGMA foreign_keys=ON');
    db.commit(0, run.view(1), run.event(1), run.detail(1, fence));
});
afterEach(async () => {
    raw.close();
    db.close();
    await rm(root, { recursive: true, force: true });
});

function commit(
    revision: number,
    patch: Partial<ReportView> = {},
    extra: Partial<CommitDetail> = {}
): void {
    const detail = { ...run.detail(revision, fence), ...extra };
    db.commit(revision - 1, run.view(revision, patch), run.event(revision), detail);
}
function start(id: string, revision: number, patch: Partial<Attempt> = {}): Attempt {
    const item = attempt(id, { workerId: id, epoch: 1, ...patch });
    db.reserve('alpha', 'trial', revision, item, fence);
    db.dispatching(ref, id, fence);
    return { ...item, status: 'Dispatching' };
}

it('settles attempts of several workers out of order without losing history', () => {
    const [a, b] = [start('a', 1), start('b', 1)];
    db.reserve('alpha', 'trial', 1, attempt('c', { workerId: 'c' }), fence);
    expect(() => {
        db.reserve('alpha', 'trial', 1, attempt('d', { workerId: 'a' }), fence);
    }).toThrow(/unique/i);
    expect(db.history(ref)).toMatchObject({
        attempts: 3,
        unsettled: [
            { id: 'a', status: 'Dispatching' },
            { id: 'b' },
            { id: 'c', status: 'Reserved' },
        ],
    });
    const evidence = [run.evidence('proof')];
    const doneB: Attempt = { ...b, status: 'Observed', evidenceIds: ['proof'] };
    commit(2, { attempts: [doneB], evidence });
    const doneA: Attempt = { ...a, status: 'Unknown', reason: 'timeout' };
    commit(3, { attempts: [doneB, doneA], evidence });
    expect(db.history(ref).unsettled.map((item) => item.id)).toEqual(['c']);
    // Later views may order records differently, but may not drop or change them.
    commit(4, { attempts: [doneA, doneB], evidence });
    const rewrites: Partial<ReportView>[] = [
        { attempts: [doneA], evidence },
        { attempts: [{ ...doneA, reason: 'other' }, doneB], evidence },
        { attempts: [doneA, { ...doneB, status: 'Failed' }], evidence },
        { attempts: [doneA, doneB], evidence: [{ ...run.evidence('proof'), bytes: 3 }] },
    ];
    for (const patch of rewrites)
        expect(() => {
            commit(5, patch);
        }).toThrow('History conflict');
    expect(() => {
        commit(5, { attempts: [doneA, doneB, attempt('c', { workerId: 'c' })], evidence });
    }).toThrow('not final');
    expect(db.load('alpha', 'trial').revision).toBe(4);
});

it('binds a result to its reservation and to a recorded dispatch', () => {
    const input = { partition: 'valid', value: 'ade-abcdef-1', marker: 'ade-abcdef-1' } as const;
    const reserved = attempt('a', { workerId: 'a', epoch: 4, input, marker: input.marker });
    db.reserve('alpha', 'trial', 1, reserved, fence);
    const done: Attempt = { ...reserved, status: 'Observed' };
    expect(() => {
        commit(2, { attempts: [done] });
    }).toThrow(/reservation/);
    db.dispatching(ref, 'a', fence);
    expect(() => {
        db.dispatching(ref, 'a', fence);
    }).toThrow('not reserved');
    const forged: Partial<Attempt>[] = [
        { epoch: 5 },
        { workerId: 'b' },
        { marker: 'ade-abcdef-2' },
        { input: { ...input, value: 'other' } },
        { effect: 'create' },
    ];
    for (const patch of forged) {
        expect(() => {
            commit(2, { attempts: [{ ...done, ...patch }] });
        }).toThrow(/reservation/);
    }
    commit(2, { attempts: [done] });
});

it('does not stop a run while an attempt is open', () => {
    const open = start('a', 1);
    expect(() => {
        db.commit(1, run.view(2, {}, 'Finished'), run.event(2), run.detail(2, fence));
    }).toThrow('Outstanding dispatch');
    const attempts: Attempt[] = [{ ...open, status: 'Unknown', reason: 'cancelled' }];
    db.commit(1, run.view(2, { attempts }, 'Finished'), run.event(2), run.detail(2, fence));
    expect(() => {
        commit(3, { attempts });
    }).toThrow('inactive run');
});

it('keeps the previous revision when a commit fails halfway and accepts the retry', () => {
    const attempts: Attempt[] = [{ ...start('a', 1), status: 'Observed' }];
    const patch = {
        attempts,
        states: [state('s1')],
        pending: [{ stateId: 's1', actionId: 'x', reason: 'queued' }],
    };
    const tables = [
        'run',
        'attempt',
        'ui_state',
        'task',
        'ledger',
        'checkpoint',
        'outbox',
        'run_control',
    ];
    const dump = (): unknown => tables.map((name) => raw.prepare(`SELECT * FROM ${name}`).all());
    const before = dump();
    // The checkpoint is the last write of the transaction.
    raw.exec(
        "CREATE TRIGGER fault BEFORE INSERT ON checkpoint BEGIN SELECT RAISE(ABORT,'disk'); END"
    );
    const extra = { checkpoint: run.checkpoint(2) };
    expect(() => {
        commit(2, patch, extra);
    }).toThrow('disk');
    expect(dump()).toEqual(before);
    expect(db.load('alpha', 'trial')).toEqual(run.view(1));
    expect(db.history(ref).unsettled).toHaveLength(1);
    raw.exec('DROP TRIGGER fault');
    commit(2, patch, extra);
    expect(db.load('alpha', 'trial')).toEqual(run.view(2, patch));
    expect(db.history(ref)).toMatchObject({
        revision: 2,
        unsettled: [],
        entries: [{ seq: 1 }, { seq: 2 }],
    });
});

it('keeps the newest three checkpoints and returns damaged ones as stored', () => {
    for (let seq = 2; seq <= 7; seq++)
        commit(seq, {}, seq === 4 ? {} : { checkpoint: run.checkpoint(seq) });
    expect(db.history(ref).checkpoints).toEqual([7, 6, 5].map((seq) => run.checkpoint(seq)));
    raw.exec('UPDATE checkpoint SET payload=\'{"version":\' WHERE seq=7');
    raw.exec("UPDATE checkpoint SET payload='[]' WHERE seq=6");
    expect(db.history(ref).checkpoints).toEqual(['{"version":', [], run.checkpoint(5)]);
    expect(db.history(ref).entries.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const wrong of [{ ...run.checkpoint(7) }, { ...run.checkpoint(8), runId: 'other' }]) {
        expect(() => {
            commit(8, {}, { checkpoint: wrong });
        }).toThrow('Mismatched checkpoint');
    }
    const { entry } = run.detail(7, fence);
    expect(() => {
        commit(8, {}, { entry });
    }).toThrow('Mismatched ledger entry');
});

it('refuses to replay a ledger with a gap or an invalid entry', () => {
    commit(2);
    commit(3);
    raw.exec('DELETE FROM ledger WHERE seq=2');
    expect(() => db.history(ref)).toThrow('Incomplete ledger');
    raw.exec("INSERT INTO ledger SELECT service_id,id,2,'{}' FROM run");
    expect(() => db.history(ref)).toThrow();
    raw.exec('DELETE FROM ledger WHERE seq>1');
    expect(() => db.history(ref)).toThrow('Incomplete ledger');
});

it('never lowers the shared counters', () => {
    db.countAi(ref, 4, fence);
    db.countAi(ref, 2, fence);
    start('a', 1);
    start('b', 1);
    // This view was built before the reservations were counted.
    commit(2);
    expect(db.history(ref)).toMatchObject({ attempts: 2, aiCalls: 4 });
});

it('changes permissions only together with a journaled amendment', () => {
    const { scope } = run.view(1);
    const allow = ['read', 'create'] as const;
    const change: LedgerChange = { type: 'policy', effect: 'create', change: 'grant' };
    const amended = run.detail(2, fence, change);
    expect(() => {
        commit(2, { scope: { ...scope, allow } });
    }).toThrow('scope changed');
    for (const patch of [
        { role: 'admin' },
        { isolated: false },
        { environment: 'production' },
        { policyVersion: 1 },
    ] as const) {
        expect(() => {
            commit(2, { scope: { ...scope, ...patch } }, amended);
        }).toThrow('scope changed');
    }
    commit(2, { scope: { ...scope, allow } }, amended);
    expect(() => {
        commit(3);
    }).toThrow('scope changed');
    commit(3, { scope: { ...scope, allow } });
});

it('projects requests, resources and sessions and never forgets an obligation', () => {
    const attempts: Attempt[] = [{ ...start('make', 1), status: 'Observed' }];
    const session = {
        id: 'vault-1',
        role: 'member',
        account: 'primary',
        status: 'Valid',
        method: 'user',
        signals: ['label'],
        verifiedAt: 1,
        expiresAt: 99,
    } as const;
    const asked = run.intervention('ask');
    const made = run.resource('r1', 'make');
    const save = (revision: number, patch: Parameters<typeof run.autonomy>[0]): void => {
        commit(revision, { attempts, autonomy: run.autonomy(patch) });
    };
    save(2, { interventions: [asked], resources: [made], sessions: [session] });
    const cleaned = { ...made, cleanup: { ...made.cleanup, status: 'Cleaned' as const } };
    const resolved = { ...asked, status: 'Resolved' as const };
    save(3, {
        interventions: [resolved],
        resources: [cleaned],
        sessions: [{ ...session, id: 'vault-2' }],
    });
    expect(raw.prepare('SELECT request_id,status FROM intervention').all()).toEqual([
        { request_id: 'ask', status: 'Resolved' },
    ]);
    expect(raw.prepare('SELECT marker,cleanup FROM owned_resource').all()).toEqual([
        { marker: 'ade-abcdef-1', cleanup: 'Cleaned' },
    ]);
    expect(raw.prepare('SELECT * FROM session_ref').all()).toEqual([
        {
            service_id: 'alpha',
            run_id: 'trial',
            id: 'vault-2',
            role: 'member',
            account: 'primary',
            status: 'Valid',
            expires_at: 99,
        },
    ]);
    for (const patch of [
        { resources: [cleaned] },
        { interventions: [resolved] },
        { interventions: [resolved], resources: [{ ...cleaned, marker: 'ade-abcdef-2' }] },
    ]) {
        expect(() => {
            save(4, patch);
        }).toThrow('History conflict');
    }
    expect(() => {
        save(4, {
            interventions: [resolved],
            resources: [cleaned, run.resource('r2', 'unknown', { marker: 'ade-abcdef-2' })],
        });
    }).toThrow(/foreign key/i);
    expect(() => {
        save(4, {
            interventions: [resolved, run.intervention('x', { runId: 'other' })],
            resources: [cleaned],
        });
    }).toThrow('Foreign record');
});

it('serves readers a consistent revision while a writer commits', () => {
    const reader = new SQLiteRunStoreAdapter(root);
    try {
        raw.exec('BEGIN');
        const seen = (): unknown => raw.prepare('SELECT revision FROM run').get();
        expect(seen()).toEqual({ revision: 1 });
        commit(2);
        expect(seen()).toEqual({ revision: 1 });
        expect(reader.load('alpha', 'trial').revision).toBe(2);
        raw.exec('COMMIT');
        expect(seen()).toEqual({ revision: 2 });
        raw.exec('BEGIN IMMEDIATE; UPDATE run SET revision=50');
        expect(reader.load('alpha', 'trial').revision).toBe(2);
        expect(reader.history(ref).entries).toHaveLength(2);
        expect(reader.locate('trial').revision).toBe(2);
        raw.exec('ROLLBACK');
    } finally {
        reader.close();
    }
});
