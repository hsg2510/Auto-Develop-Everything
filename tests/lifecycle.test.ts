import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import type { Attempt, Receipt, ReportView, RunSummary } from '@ade/contracts';
import { Lab, type FakeProcess } from './support/lab.js';

const seen = (view: ReportView) => view.features.map(({ name }) => name);
function used(view: ReportView, name: string): readonly Attempt[] {
    const ids = new Set(
        view.states
            .flatMap(({ observation }) => observation.actions)
            .filter((action) => action.name === name)
            .map(({ id }) => id)
    );
    return view.attempts.filter((a) => ids.has(a.actionId) && a.status === 'Observed');
}
function statement(lab: Lab, sql: string): void {
    const db = new DatabaseSync(path.join(lab.root, 'ade.sqlite'));
    try {
        db.exec(sql);
    } finally {
        db.close();
    }
}
/** Starts a run and calls back once, as soon as it has used the given number of actions. */
function during(lab: Lab, after: number, act: (process: FakeProcess, attempt: Attempt) => void) {
    let count = 0;
    const process: FakeProcess = lab.process({
        probe: (boundary, attempt) => {
            if (boundary !== 'reserved' || !attempt) return;
            count++;
            if (count === after) act(process, attempt);
        },
    });
    return process;
}
function idOf(lab: Lab): string {
    const db = new DatabaseSync(path.join(lab.root, 'ade.sqlite'), { readOnly: true });
    try {
        const id = db.prepare('SELECT id FROM run').get()?.['id'];
        if (typeof id !== 'string') throw new Error('No run');
        return id;
    } finally {
        db.close();
    }
}
/** Another terminal asks while the first process is still exploring. */
async function askFrom(lab: Lab, how: 'pause' | 'cancel') {
    const asked = Promise.withResolvers<RunSummary>();
    const process = during(lab, 20, () => {
        lab.process().stop(idOf(lab), how).then(asked.resolve, asked.reject);
    });
    const receipt = await process.explore();
    return { process, receipt, answer: await asked.promise };
}

async function killed(lab: Lab, after: number): Promise<string> {
    const first = during(lab, after, (process) => process.kill());
    await expect(first.explore()).rejects.toThrow('Killed');
    return idOf(lab);
}
async function finish(lab: Lab, request: Parameters<FakeProcess['resume']>[0]) {
    const process = lab.process();
    const receipt: Receipt = await process.resume(request);
    return process.view(receipt);
}

describe('pause, resume and cancel', () => {
    it('pauses a live run from another process and continues it in a third', async () => {
        await using lab = await Lab.create();
        lab.site.latencyMs = 2;
        const { process, receipt, answer } = await askFrom(lab, 'pause');
        expect(receipt).toMatchObject({ status: 'Paused', stopReason: null });
        expect(answer).toMatchObject({ status: 'Paused', runId: receipt.runId });
        const paused = process.view(receipt);
        expect(paused.attempts.length).toBeLessThan(60);
        const third = lab.process();
        const resumed = third.view(await third.resume({ runId: receipt.runId }));
        expect(resumed.run.lifecycle?.status).toBe('Finished');
        expect(seen(resumed)).toEqual(expect.arrayContaining(['Show shifts', 'Show map']));
        expect(resumed.attempts.slice(0, paused.attempts.length)).toEqual(paused.attempts);
        expect(resumed.autonomy?.recoveries.map(({ cause }) => cause)).toEqual(['paused']);
        expect(lab.site.created).toHaveLength(1);
    });
    it('cancels a live run, keeps its data and refuses to resume it', async () => {
        await using lab = await Lab.create();
        lab.site.latencyMs = 2;
        const { process, receipt } = await askFrom(lab, 'cancel');
        expect(receipt).toMatchObject({ status: 'Finished', stopReason: 'Cancelled' });
        const kept = process.view(receipt).autonomy?.resources.map(({ cleanup }) => cleanup.status);
        expect(new Set(kept)).not.toContain('Pending');
        const again = lab.process().resume({ runId: receipt.runId });
        await expect(again).rejects.toThrow('Run is finished');
    });
    it('pauses and cancels a run whose process is gone', async () => {
        await using lab = await Lab.create();
        const first = during(lab, 15, (process) => process.kill());
        await expect(first.explore()).rejects.toThrow('Killed');
        const runId = idOf(lab);
        const second = lab.process();
        expect(second.requests(runId)).toMatchObject({ status: 'Interrupted', active: false });
        expect(await second.stop(runId, 'pause')).toMatchObject({ status: 'Paused' });
        const cancelled = await lab.process().stop(runId, 'cancel');
        expect(cancelled).toMatchObject({ status: 'Finished', active: false });
    });
    it('lets only one process resume a run', async () => {
        await using lab = await Lab.create();
        lab.site.latencyMs = 1;
        const first = during(lab, 15, (process) => process.kill());
        await expect(first.explore()).rejects.toThrow('Killed');
        const runId = idOf(lab);
        const results = await Promise.allSettled([
            lab.process().resume({ runId }),
            lab.process().resume({ runId }),
            lab.process().resume({ runId }),
        ]);
        const refused = results.filter((result) => result.status === 'rejected');
        expect(refused).toHaveLength(2);
        for (const { reason } of refused)
            expect(reason).toMatchObject({ message: 'Run is already active' });
        expect(lab.site.created).toHaveLength(1);
        const { serviceId } = lab.process().requests(runId);
        const view = lab.process().view({ serviceId, runId });
        expect(view.autonomy?.recoveries).toHaveLength(1);
    });
});

describe('requests to the user', () => {
    it('finishes public work, waits for a login, and continues after a verified session', async () => {
        await using lab = await Lab.create();
        lab.site.signIn = 'manual';
        const first = lab.process();
        const receipt = await first.explore();
        expect(receipt).toMatchObject({ status: 'Waiting', stopReason: null, openRequests: 1 });
        const waiting = first.view(receipt);
        expect(seen(waiting)).toEqual(expect.arrayContaining(['Show map', 'Create item']));
        expect(seen(waiting)).not.toContain('Show shifts');
        const { requests } = first.requests(receipt.runId);
        const [request] = requests;
        expect(request).toMatchObject({ kind: 'LoginRequired', status: 'Waiting' });
        if (!request) throw new Error('No request');
        expect(request.guide.length).toBeGreaterThan(0);

        // The claim alone proves nothing: nobody has signed in yet.
        const claimed = await lab.process().resolve(request.id, 'recheck');
        expect(claimed.requests[0]).toMatchObject({ status: 'Waiting' });
        const answered = await lab.process().resolve(request.id, 'login');
        expect(answered).toMatchObject({ status: 'Waiting' });
        expect(answered.requests[0]).toMatchObject({ id: request.id, status: 'Resolved' });
        await expect(lab.process().resolve(request.id, 'recheck')).rejects.toThrow(
            'Request is closed'
        );

        const last = lab.process();
        const view = last.view(await last.resume({ runId: receipt.runId }));
        expect(seen(view)).toContain('Show shifts');
        expect(used(view, 'Show shifts').every(({ role }) => role === 'member')).toBe(true);
        expect(lab.site.created).toHaveLength(1);
        expect(lab.site.remaining).toEqual([]);
    });
    it('records a declined login once and finishes without it', async () => {
        await using lab = await Lab.create();
        lab.site.signIn = 'manual';
        const first = lab.process();
        const { runId } = await first.explore();
        const [request] = first.requests(runId).requests;
        if (!request) throw new Error('No request');
        const closed = await lab.process().resolve(request.id, 'cancel');
        expect(closed.requests).toMatchObject([{ status: 'Cancelled' }]);
        const last = lab.process();
        const receipt = await last.resume({ runId });
        expect(receipt).toMatchObject({ status: 'Finished', openRequests: 0 });
        expect(last.requests(runId).requests).toHaveLength(1);
    });
    it.each(['the service', 'this computer'])(
        'signs in again when %s loses the session',
        async (who) => {
            await using lab = await Lab.create();
            let expired = false;
            const process = lab.process({
                probe: (_, attempt) => {
                    if (expired || attempt?.role !== 'member' || attempt.kind !== 'explore') return;
                    expired = true;
                    if (who === 'this computer')
                        for (const id of lab.site.sessions.keys()) lab.site.lostFiles.add(id);
                    lab.site.sessions.clear();
                },
            });
            const view = process.view(await process.explore());
            expect(expired).toBe(true);
            expect(seen(view)).toContain('Show shifts');
            const states = view.autonomy?.sessions.map(({ status }) => status);
            expect(states).toEqual(expect.arrayContaining(['Expired', 'Valid']));
            expect(lab.site.created).toHaveLength(1);
        }
    );
});

describe('changes whose answer is lost', () => {
    it('links the stored record to the original attempt', async () => {
        await using lab = await Lab.create();
        lab.site.loseNext = 'after';
        const process = lab.process();
        const view = process.view(await process.explore());
        expect(lab.site.created).toHaveLength(1);
        expect(lab.site.remaining).toEqual([]);
        const creation = view.attempts.find(({ effect }) => effect === 'create');
        expect(creation).toMatchObject({ status: 'Observed', reason: 'reconciled' });
        expect(view.autonomy?.unresolvedWrites).toEqual([]);
    });
    it('never repeats a change that cannot be found and asks instead', async () => {
        await using lab = await Lab.create();
        lab.site.loseNext = 'before';
        const process = lab.process();
        const receipt = await process.explore();
        const view = process.view(receipt);
        expect(receipt.status).toBe('Waiting');
        expect(view.attempts.filter(({ effect }) => effect === 'create')).toHaveLength(1);
        expect(view.autonomy?.unresolvedWrites).toHaveLength(1);
        expect(view.autonomy?.interventions).toMatchObject([
            { kind: 'UncertainWrite', status: 'Waiting', condition: { type: 'marker' } },
        ]);
        expect(lab.site.created).toEqual([]);
    });
});

describe('damaged or changed conditions', () => {
    it('discards damaged checkpoints and rebuilds the same state from the ledger', async () => {
        await using lab = await Lab.create();
        const runId = await killed(lab, 60);
        statement(lab, "UPDATE checkpoint SET payload = replace(payload, 'queued', 'broken')");
        const view = await finish(lab, { runId });
        const [recovery] = view.autonomy?.recoveries ?? [];
        expect(recovery?.discarded.length).toBeGreaterThan(0);
        expect(recovery?.checkpointSeq).toBeNull();
        expect(lab.site.created).toHaveLength(1);
        expect(lab.site.remaining).toEqual([]);
    });
    it('rolls a failed commit back completely and continues from the previous one', async () => {
        await using lab = await Lab.create();
        const first = during(lab, 30, () => {
            const failure = "SELECT RAISE(ABORT, 'disk failure')";
            statement(lab, `CREATE TRIGGER broken BEFORE INSERT ON outbox BEGIN ${failure}; END`);
        });
        await expect(first.explore()).rejects.toThrow('disk failure');
        const runId = idOf(lab);
        const { serviceId, revision } = first.requests(runId);
        const stored = first.view({ serviceId, runId });
        expect(stored.revision).toBe(revision);
        expect(first.store.events(serviceId, runId)).toHaveLength(revision);
        expect(first.store.history({ serviceId, runId }).unsettled).toHaveLength(1);
        statement(lab, 'DROP TRIGGER broken');
        const view = await finish(lab, { runId });
        expect(view.run.lifecycle?.status).toBe('Finished');
        expect(lab.site.created).toHaveLength(1);
        const referenced = view.evidence.map(({ path: file }) => file);
        expect(new Set(referenced).size).toBe(referenced.length);
    });
    it('stops queued changes after their permission was withdrawn', async () => {
        await using lab = await Lab.create();
        const runId = await killed(lab, 5);
        const view = await finish(lab, { runId, allow: ['input'] });
        expect(view.scope.allow.toSorted()).toEqual(['input', 'read', 'ui']);
        expect(view.autonomy?.amendments.map(({ effect, change }) => change + effect)).toEqual(
            expect.arrayContaining(['revokecreate', 'revokeupdate', 'revokedelete'])
        );
        expect(view.attempts.every(({ effect }) => effect !== 'create')).toBe(true);
        expect(lab.site.log).toEqual([]);
        await expect(finish(lab, { runId, allow: ['external'] })).rejects.toThrow();
    });
    it('explores a renamed control from the new screen instead of the old one', async () => {
        await using lab = await Lab.create();
        const runId = await killed(lab, 5);
        lab.site.renamed.set('Show map', 'Show plan');
        const view = await finish(lab, { runId });
        expect(seen(view)).toContain('Show plan');
        expect(used(view, 'Show plan').length).toBeGreaterThan(0);
        expect(view.run.lifecycle?.status).toBe('Finished');
    });
});

describe('parallel workers', () => {
    it('share one budget, never overlap changes and divide the work', async () => {
        await using lab = await Lab.create();
        lab.site.latencyMs = 3;
        const process = lab.process();
        const view = process.view(await process.explore({ workers: 4 }));
        expect(view.autonomy?.workers.length).toBeGreaterThan(1);
        expect(lab.site.overlapping).toEqual([]);
        expect(lab.site.created).toHaveLength(1);
        expect(lab.site.remaining).toEqual([]);
        const work = view.attempts
            .filter(({ kind, status }) => kind === 'explore' && status === 'Observed')
            .map((a) => [a.from, a.actionId, a.role, a.input?.partition].join('/'));
        expect(work).toHaveLength(new Set(work).size);
    });
    it('carry out a suggested scenario although one of them is always busy', async () => {
        await using lab = await Lab.create();
        lab.site.latencyMs = 3;
        const goal = 'Plan a visit';
        const process = lab.process({
            model: {
                propose: ({ candidates }) => {
                    const actionIds = ['Show hours', 'Show map'].flatMap((name) =>
                        candidates.filter((item) => item.name === name).map(({ id }) => id)
                    );
                    const scenarios = actionIds.length === 2 ? [{ goal, actionIds }] : [];
                    return Promise.resolve({ proposals: [], nextActionIds: [], scenarios });
                },
            },
        });
        const request = { workers: 4, maxActions: 100, ai: true, profile: 'quick' } as const;
        const view = process.view(await process.explore(request));
        expect(view.run.stopReason).toBe('ActionLimit');
        expect(view.autonomy?.plans).toContainEqual(
            expect.objectContaining({ goal, origin: 'model', status: 'Completed' })
        );
        const work = view.attempts
            .filter(({ kind, status }) => kind === 'explore' && status === 'Observed')
            .map((a) => [a.from, a.actionId, a.role, a.input?.partition].join('/'));
        expect(work).toHaveLength(new Set(work).size);
    });
    it('stop exactly at the global limit', async () => {
        await using lab = await Lab.create();
        lab.site.latencyMs = 2;
        const process = lab.process();
        const request = { workers: 4, maxActions: 23, allow: ['input'] } as const;
        const receipt = await process.explore(request);
        const view = process.view(receipt);
        expect(receipt.stopReason).toBe('ActionLimit');
        expect([view.run.used, view.attempts.length]).toEqual([23, 23]);
    });
    it('refuse the late result of a worker that lost its lease', async () => {
        await using lab = await Lab.create();
        let stalls = 0;
        const browser = lab.site.browser.bind(lab.site);
        lab.site.browser = () => {
            const page = browser();
            const dispatch = page.dispatch.bind(page);
            page.dispatch = async (spec, permit) => {
                if (spec.name === 'Show map' && stalls === 0) {
                    stalls++;
                    await delay(700);
                }
                return dispatch(spec, permit);
            };
            return page;
        };
        lab.site.latencyMs = 5;
        const process = lab.process({ leaseMs: 300 });
        const view = process.view(await process.explore({ workers: 3 }));
        expect(stalls).toBe(1);
        const stale = view.autonomy?.workers.reduce((sum, worker) => sum + worker.stale, 0);
        expect(stale).toBe(1);
        const map = view.attempts.filter(({ reason }) => reason === 'stale-lease');
        expect(map).toHaveLength(1);
        expect(used(view, 'Show map').length).toBeGreaterThan(0);
        expect(view.run.used).toBe(view.attempts.length);
        expect(lab.site.created).toHaveLength(1);
    });
});
