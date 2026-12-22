import { beforeEach, afterEach, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import type {
    Attempt,
    ReportView,
    RunEvent,
    UIState,
    FeatureRecord,
    Evidence,
} from '@ade/contracts';
import { SQLiteRunStoreAdapter } from './index.js';

let root: string;
let db: SQLiteRunStoreAdapter;
beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'ade-db-'));
    db = new SQLiteRunStoreAdapter(root);
});
afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
});

function snapshot(revision: number, serviceId = 'alpha'): ReportView {
    const scope = { serviceId, runId: 'trial' };
    const url = 'https://example.test';
    return {
        schemaVersion: 1,
        ...scope,
        revision,
        url,
        profile: 'test',
        strategy: 'bfs',
        durationMs: 1,
        partial: false,
        scope: {
            serviceId,
            origin: url,
            environment: 'unknown',
            role: 'guest',
            isolated: false,
            allow: [],
            ai: false,
            screenshots: false,
            policyVersion: 1,
        },
        run: {
            version: 1,
            ...scope,
            seq: revision,
            used: 0,
            aiCalls: 0,
            stagnant: 0,
            limits: {
                maxActions: 10,
                maxAi: 0,
                maxDepth: 2,
                maxDurationMs: 30_000,
                stagnation: 3,
                workers: 1,
            },
            startedAt: 1,
            stopReason: null,
        },
        diagnostics: [],
        features: [],
        relations: [],
        states: [],
        transitions: [],
        attempts: [],
        evidence: [],
        scenarios: [],
        pending: [],
        discoveries: [],
    };
}
function message(seq: number, serviceId = 'alpha'): RunEvent {
    return {
        id: 'event-' + String(seq),
        runId: 'trial',
        serviceId,
        kind: seq === 1 ? 'RunStarted' : 'AttemptFinished',
        seq,
    };
}

const dispatch: Attempt = {
    id: 'try',
    actionId: 'open',
    from: null,
    featureId: null,
    effect: 'read',
    kind: 'seed',
    status: 'Dispatching',
    reason: null,
    startedAt: 1,
    evidenceIds: [],
};
const evidence: Evidence = {
    id: 'proof',
    serviceId: 'alpha',
    runId: 'trial',
    kind: 'snapshot',
    path: 'evidence/' + 'a'.repeat(64) + '.json',
    sha256: 'a'.repeat(64),
    bytes: 2,
    capturedAt: 1,
    collector: 'test',
    masked: true,
    expiresAt: null,
};
const state: UIState = {
    id: 's1',
    template: '/',
    instances: ['/'],
    evidenceIds: ['proof'],
    path: [],
    observation: {
        url: 'https://example.test',
        title: 'home',
        revision: 'obs',
        actions: [],
        dialogs: [],
        headings: [],
        summary: '',
        stable: true,
        network: [],
    },
};
const feature: FeatureRecord = {
    id: 'browse',
    name: 'Browse',
    description: '',
    category: 'navigation',
    context: '',
    aliases: [],
    actionIds: ['open'],
    stateIds: ['s1'],
    levels: ['Discovered'],
    confidence: 1,
    verdict: 'UNCHECKED',
    preconditions: [],
    inputs: [],
    constraints: [],
    expectedEffects: [],
    observedEffects: [],
    sideEffects: [],
    evidenceIds: ['proof'],
    paths: [['open']],
    checks: [],
    claims: [
        {
            id: 'clue',
            origin: 'browser',
            level: 'Discovered',
            statement: 'button',
            evidenceIds: ['proof'],
            attemptId: 'try',
        },
    ],
};
function complete(revision: number): ReportView {
    return {
        ...snapshot(revision),
        evidence: [evidence],
        attempts: [{ ...dispatch, status: 'Observed', evidenceIds: ['proof'] }],
        states: [state],
        features: [feature],
    };
}

it('persists dispatch before the result, rejects stale or duplicate work, and reopens unchanged', () => {
    db.commit(0, snapshot(1), message(1));
    db.reserve('alpha', 'trial', 1, dispatch);
    db.close();
    db = new SQLiteRunStoreAdapter(root);
    expect(() => {
        db.reserve('alpha', 'trial', 1, { ...dispatch, id: 'other' });
    }).toThrow();
    expect(() => {
        db.commit(1, snapshot(2), message(2));
    }).toThrow();
    db.commit(1, complete(2), message(2));
    expect(() => {
        db.commit(1, complete(2), message(2));
    }).toThrow();
    expect(() => {
        db.reserve('alpha', 'trial', 1, { ...dispatch, id: 'other' });
    }).toThrow();
    expect(() => {
        db.reserve('alpha', 'trial', 2, dispatch);
    }).toThrow();
    const report = complete(3);
    const done = { ...report, run: { ...report.run, stopReason: 'Exhausted' as const } };
    db.commit(2, done, { ...message(3), kind: 'RunFinished' });
    expect(() => {
        db.reserve('alpha', 'trial', 3, { ...dispatch, id: 'other' });
    }).toThrow();
    db.close();
    db = new SQLiteRunStoreAdapter(root);
    expect(db.load('alpha', 'trial')).toEqual(done);
    const inspect = new DatabaseSync(path.join(root, 'ade.sqlite'), { readOnly: true });
    try {
        expect(inspect.prepare('SELECT COUNT(*) AS n FROM feature_revision').get()).toMatchObject({
            n: 1,
        });
        expect(inspect.prepare('SELECT evidence_id FROM claim_evidence').get()).toMatchObject({
            evidence_id: 'proof',
        });
        expect(inspect.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
        inspect.close();
    }
});

it('accepts the proof that nothing was sent only together with an observed result', () => {
    db.commit(0, snapshot(1), message(1));
    db.reserve('alpha', 'trial', 1, dispatch);
    const settle = (patch: Partial<Attempt>) => {
        const report = complete(2);
        const attempts = report.attempts.map((item) => ({ ...item, ...patch }));
        db.commit(1, { ...report, attempts }, message(2));
    };
    expect(() => {
        settle({ local: true, status: 'Unknown', reason: 'interrupted' });
    }).toThrow('conflicting reservation');
    expect(() => {
        settle({ local: true, effect: 'delete' });
    }).toThrow('conflicting reservation');
    settle({ local: true });
    expect(db.load('alpha', 'trial').attempts).toMatchObject([{ local: true }]);
});

it('rolls back graph, revision and outbox when a scoped foreign key or event id fails', () => {
    db.commit(0, snapshot(1), message(1));
    db.reserve('alpha', 'trial', 1, dispatch);
    const broken = {
        ...complete(2),
        relations: [{ from: 'browse', to: 'missing', kind: 'LEADS_TO' as const, basis: 'test' }],
    };
    expect(() => {
        db.commit(1, broken, message(2));
    }).toThrow(/foreign key/i);
    expect(() => {
        db.commit(1, complete(2), { ...message(2), id: 'event-1' });
    }).toThrow();
    expect(db.load('alpha', 'trial')).toEqual(snapshot(1));
    expect(db.events('alpha', 'trial')).toEqual([message(1)]);
    db.commit(1, complete(2), message(2));
    expect(db.events('alpha', 'trial')).toEqual([message(1), message(2)]);
});

it('isolates scopes sharing identifiers and rejects forged references', () => {
    db.commit(0, snapshot(1), message(1));
    db.commit(0, snapshot(1, 'bravo'), message(1, 'bravo'));
    expect(() => {
        db.commit(1, complete(2), message(2));
    }).toThrow();
    db.reserve('alpha', 'trial', 1, dispatch);
    expect(() => {
        db.commit(
            1,
            { ...complete(2), evidence: [{ ...evidence, serviceId: 'bravo' }] },
            message(2)
        );
    }).toThrow();
    expect(() => {
        db.commit(1, { ...complete(2), evidence: [] }, message(2));
    }).toThrow();
    expect(() => {
        db.commit(1, complete(2), message(2, 'bravo'));
    }).toThrow();
    db.commit(1, complete(2), message(2));
    expect(db.load('bravo', 'trial')).toEqual(snapshot(1, 'bravo'));
    expect(db.events('bravo', 'trial')).toEqual([message(1, 'bravo')]);
    expect(() => db.load('unknown', 'trial')).toThrow();
});

it('preserves the dispatch intent and append-only evidence and attempt history', () => {
    db.commit(0, snapshot(1), message(1));
    db.reserve('alpha', 'trial', 1, dispatch);
    const changed = {
        ...complete(2),
        attempts: [{ ...dispatch, status: 'Observed' as const, effect: 'create' as const }],
    };
    expect(() => {
        db.commit(1, changed, message(2));
    }).toThrow(/reservation/);
    db.commit(1, complete(2), message(2));
    expect(() => {
        db.commit(2, snapshot(3), message(3));
    }).toThrow(/history/i);
    expect(() => {
        db.commit(2, { ...complete(3), evidence: [{ ...evidence, bytes: 4 }] }, message(3));
    }).toThrow(/history/i);
    expect(db.load('alpha', 'trial')).toEqual(complete(2));
});
