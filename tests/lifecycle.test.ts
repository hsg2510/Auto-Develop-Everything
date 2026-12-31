import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

/** The service refuses all further requests once the run has used that many actions. */
function refusedAfter(lab: Lab, actions: number): FakeProcess {
    return during(lab, actions, () => {
        lab.site.refusing = true;
    });
}
/** Nothing leads to a login page, and nobody named a role for the run. */
async function shop() {
    const lab = await Lab.create();
    lab.site.signIn = 'manual';
    lab.site.removed.add('Desk');
    lab.site.privateItems = true;
    return lab;
}
const topics = (view: ReportView) =>
    seen(view).filter((name) => name.startsWith('Show topic') && used(view, name).length > 0)
        .length;
function asked(process: FakeProcess, runId: string) {
    const [request] = process.requests(runId).requests;
    if (!request) throw new Error('No request');
    return request;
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
    describe('a service that only offers a login', () => {
        const open = { login: undefined };
        it('asks the user to sign in and then explores what only members see', async () => {
            await using lab = await shop();
            const first = lab.process();
            const receipt = await first.explore(open);
            expect(receipt).toMatchObject({ status: 'Waiting', openRequests: 1 });
            expect(seen(first.view(receipt))).not.toContain('Create item');
            const request = asked(first, receipt.runId);
            expect(request).toMatchObject({
                kind: 'LoginRequired',
                reason: 'login-offered',
                affected: [],
            });
            await lab.process().resolve(request.id, 'login');
            const last = lab.process();
            const view = last.view(await last.resume({ runId: receipt.runId }));
            expect(view.run.lifecycle?.status).toBe('Finished');
            const creations = used(view, 'Create item');
            expect(creations.map(({ role }) => role)).toContain('member');
            expect(lab.site.remaining).toEqual([]);
        });
        it('does not ask when the user wants no login', async () => {
            await using lab = await shop();
            const process = lab.process();
            const login = { role: 'member', account: 'primary', policy: 'never' } as const;
            const receipt = await process.explore({ login });
            expect(receipt).toMatchObject({ status: 'Finished', stopReason: 'Exhausted' });
            expect(process.requests(receipt.runId).requests).toEqual([]);
        });
        it.each([1, 4])(
            'keeps half of the budget for the login with %i workers',
            async (workers) => {
                await using lab = await shop();
                lab.site.topics = 26;
                const first = lab.process();
                const limits = { maxActions: 60, workers };
                const receipt = await first.explore({ ...open, ...limits });
                expect(receipt.status).toBe('Waiting');
                const before = first.view(receipt).run.used;
                // A worker finishes the step that it has begun.
                expect(before).toBeGreaterThanOrEqual(30);
                expect(before).toBeLessThan(30 + workers * 4);
                await lab.process().resolve(asked(first, receipt.runId).id, 'login');
                const last = lab.process();
                const view = last.view(await last.resume({ runId: receipt.runId }));
                expect(view.run.used).toBeLessThanOrEqual(60);
                expect(view.attempts.some(({ role }) => role === 'member')).toBe(true);
            }
        );
        it('goes on without a login once the user puts it off', async () => {
            await using lab = await shop();
            lab.site.topics = 26;
            const first = lab.process();
            const waiting = await first.explore({ ...open, maxActions: 40 });
            const { runId } = waiting;
            expect(topics(first.view(waiting))).toBeLessThan(26);
            await lab.process().resolve(asked(first, runId).id, 'defer');
            const last = lab.process();
            const receipt = await last.resume({ runId });
            expect(receipt.status).toBe('Finished');
            expect(last.requests(runId).requests).toHaveLength(1);
            const view = last.view(receipt);
            expect(topics(view)).toBe(26);
            expect(view.attempts.every(({ role }) => role === undefined)).toBe(true);
        });
    });
    // An undisturbed run looks its record up ten times, the last three after deleting it. Every
    // moment is a run of its own, so a slow disk never has to store all of them in one test.
    it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])(
        'BUSY-COMPUTER-03 signs in again when the session ends at lookup %i of a record',
        async (moment) => {
            await using lab = await Lab.create();
            lab.site.privateItems = true;
            let lookups = 0;
            const ended: string[] = [];
            const process = lab.process({
                probe: (point, attempt) => {
                    if (point !== 'reserved' || attempt?.role !== 'member') return;
                    if (attempt.kind !== 'reconcile' || ++lookups !== moment) return;
                    ended.push(...lab.site.sessions.keys());
                    lab.site.sessions.clear();
                },
            });
            const view = process.view(await process.explore());
            const { sessions = [], resources = [] } = view.autonomy ?? {};
            expect(ended).toHaveLength(1);
            expect(sessions).toMatchObject([
                { id: ended[0], status: 'Expired' },
                { status: 'Valid' },
            ]);
            expect(lab.site.logins).toBe(2);
            expect(resources.map(({ cleanup }) => cleanup.status)).toEqual(['Cleaned']);
            expect(lab.site.remaining).toEqual([]);
            expect(lab.site.created).toHaveLength(1);
        }
    );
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

function links(view: ReportView): ReadonlySet<string> {
    const actions = view.states.flatMap(({ observation }) => observation.actions);
    return new Set(actions.flatMap(({ id, href }) => (href === undefined ? [] : [id])));
}
function missed(view: ReportView): readonly Attempt[] {
    return view.attempts.filter(({ reason }) => reason === 'shortcut-mismatch');
}
describe('returning to a screen', () => {
    const reading = { allow: ['input'], maxActions: 400, profile: 'quick' } as const;
    it('opens the address of a known link instead of clicking through every page', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const view = process.view(await process.explore(reading));
        const known = links(view);
        const back = view.attempts.filter(({ kind }) => kind === 'restore');
        expect(back.some(({ actionId }) => known.has(actionId))).toBe(true);
        expect(back.every(({ from }) => from === null)).toBe(true);
        const again = view.attempts.filter((a) => a.kind === 'replay' && known.has(a.actionId));
        // Only the way that ended at the login wall is walked once more after signing in.
        expect(again.map(({ actionId }) => actionId)).toEqual([used(view, 'Desk')[0]?.actionId]);
        expect(missed(view)).toEqual([]);
    });
    it('takes the full way where a page depends on how it was reached', async () => {
        await using lab = await Lab.create();
        lab.site.guided = true;
        const process = lab.process();
        const view = process.view(await process.explore(reading));
        expect(used(view, 'Show map').length).toBeGreaterThan(0);
        // One visit per role is enough to learn that the address alone does not lead there.
        const roles = missed(view).map(({ role }) => role ?? 'guest');
        expect(roles.length).toBeGreaterThan(0);
        expect(roles).toHaveLength(new Set(roles).size);
        expect(missed(view).every((a) => a.evidenceIds.length === 0)).toBe(true);
        // The screen without the map belongs to no recorded way, so it is no finding.
        const help = view.states.filter(({ template }) => template === '/help');
        const maps = help.map((s) => s.observation.actions.some((a) => a.name === 'Show map'));
        expect(maps).not.toContain(false);
    });
    it('accepts a page that changed since, once the full way shows the same', async () => {
        await using lab = await Lab.create();
        const runId = await killed(lab, 30);
        lab.site.renamed.set('Show hours', 'Show times');
        const view = await finish(lab, { runId, allow: ['input'] });
        const [first] = missed(view);
        if (!first) throw new Error('No direct visit saw the changed page');
        const later = view.attempts.slice(view.attempts.indexOf(first) + 1);
        const direct = later.filter((a) => a.kind === 'restore' && a.actionId === first.actionId);
        expect(direct.map(({ status }) => status)).toContain('Observed');
        expect(used(view, 'Show times').length).toBeGreaterThan(0);
    });
});

/** Until when each worker holds its task. */
function claims(lab: Lab): ReadonlyMap<string, number> {
    const db = new DatabaseSync(path.join(lab.root, 'ade.sqlite'), { readOnly: true });
    try {
        const rows = db.prepare('SELECT worker_id, lease_until FROM work_lease').all();
        return new Map(rows.map((row) => [String(row['worker_id']), Number(row['lease_until'])]));
    } finally {
        db.close();
    }
}
/**
 * The worker that creates the item stops answering until its claim has lapsed and another worker
 * looks the item up. That lookup ends only after the late result was refused. Every step waits for
 * the one before it, so the order is the same however long a commit takes.
 */
function lateCreator(lab: Lab) {
    const leaseMs = 60_000;
    const lookup = Promise.withResolvers<null>();
    const refused = Promise.withResolvers<null>();
    let creator: string | undefined;
    let held = false;
    let lapsed = false;
    let late: string | undefined;
    let returned: number | undefined;
    const process = lab.process({
        leaseMs,
        probe: (point, attempt) => {
            if (point === 'dispatching' && attempt?.effect === 'create')
                creator ??= attempt.workerId;
            if (point !== 'committed' || !held || lapsed) return;
            const all = claims(lab);
            const until = all.get(creator ?? '') ?? Infinity;
            // Only a claim that was renewed after the clock moved lasts that much longer.
            const safe = until + leaseMs / 2;
            if (![...all].every(([id, other]) => id === creator || other >= safe)) return;
            lapsed = true;
            lab.skip(until - lab.now());
        },
    });
    const browser = lab.site.browser.bind(lab.site);
    lab.site.browser = () => {
        const page = browser();
        const dispatch = page.dispatch.bind(page);
        const observe = page.observe.bind(page);
        const locate = page.locate.bind(page);
        let creating = false;
        page.dispatch = async (spec, permit) => {
            const result = await dispatch(spec, permit);
            if (spec.name !== 'Create item' || held) return result;
            held = true;
            creating = true;
            // The others renew their claims at every step, so theirs will outlast this one.
            lab.skip(leaseMs / 2);
            await lookup.promise;
            return result;
        };
        page.observe = async () => {
            const observation = await observe();
            if (creating) late ??= observation.revision;
            return observation;
        };
        page.locate = async (marker) => {
            if (held && returned === undefined) {
                lookup.resolve(null);
                await refused.promise;
                returned = lab.now();
            }
            return locate(marker);
        };
        return page;
    };
    const save = process.files.save.bind(process.files);
    vi.spyOn(process.files, 'save').mockImplementation(async (input) => {
        const saved = await save(input);
        // Storing what it saw is the last thing the late worker waits for before it is refused.
        if (late !== undefined && new TextDecoder().decode(input.data).includes(late))
            setImmediate(() => {
                refused.resolve(null);
            });
        return saved;
    });
    return {
        process,
        returned: () => {
            if (returned === undefined) throw new Error('Nobody looked the change up');
            return returned;
        },
    };
}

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
        const request = { workers: 4, maxActions: 65, ai: true, profile: 'quick' } as const;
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
    it('carry a suggested scenario from one page to the next', async () => {
        await using lab = await Lab.create();
        lab.site.latencyMs = 3;
        const goal = 'Look up the opening hours';
        const process = lab.process({
            model: {
                propose: ({ candidates, destinations }) => {
                    const link = candidates.find(({ name }) => name === 'Help');
                    const behind = destinations.find(({ via }) => via === link?.id)?.candidates;
                    const hours = behind?.find(({ name }) => name === 'Show hours');
                    const steps = link && hours ? [link.id, hours.id] : [];
                    const scenarios = steps.length > 0 ? [{ goal, actionIds: steps }] : [];
                    return Promise.resolve({ proposals: [], nextActionIds: [], scenarios });
                },
            },
        });
        const request = { workers: 2, maxActions: 200, ai: true, profile: 'quick' } as const;
        const view = process.view(await process.explore(request));
        const plan = view.autonomy?.plans.find((item) => item.goal === goal);
        expect(plan).toMatchObject({
            origin: 'model',
            status: 'Completed',
            steps: [{ name: 'Help' }, { name: 'Show hours' }],
        });
        const [first, second] = plan?.steps.map(
            ({ stateId }) => view.states.find(({ id }) => id === stateId)?.template
        ) ?? ['', ''];
        expect(first).not.toBe('/help');
        expect(second).toBe('/help');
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
        // Longer than the test may take, so that no claim runs out by itself.
        const leaseMs = 60_000;
        const repeated = Promise.withResolvers<null>();
        let uses = 0;
        const browser = lab.site.browser.bind(lab.site);
        lab.site.browser = () => {
            const page = browser();
            const dispatch = page.dispatch.bind(page);
            page.dispatch = async (spec, permit) => {
                if (spec.name === 'Show map') {
                    uses++;
                    if (uses === 1) await repeated.promise;
                    else repeated.resolve(null);
                }
                return dispatch(spec, permit);
            };
            return page;
        };
        const process = lab.process({ leaseMs });
        const drain = process.store.drain.bind(process.store);
        let lapsed = false;
        vi.spyOn(process.store, 'drain').mockImplementation((...from) => {
            // The other worker looks for commands between two tasks, so it holds no claim now.
            if (uses === 1 && !lapsed) {
                lapsed = true;
                lab.skip(leaseMs);
            }
            return drain(...from);
        });
        const view = process.view(await process.explore({ workers: 2 }));
        expect(uses).toBeGreaterThan(1);
        const stale = view.autonomy?.workers.reduce((sum, worker) => sum + worker.stale, 0);
        expect(stale).toBe(1);
        const map = view.attempts.filter(({ reason }) => reason === 'stale-lease');
        expect(map).toHaveLength(1);
        expect(used(view, 'Show map').length).toBeGreaterThan(0);
        expect(view.run.used).toBe(view.attempts.length);
        expect(lab.site.created).toHaveLength(1);
    });
    it('BUSY-COMPUTER-04 let a worker return while another one still looks its change up', async () => {
        await using lab = await Lab.create();
        lab.site.latencyMs = 3;
        lab.site.topics = 8;
        const { process, returned } = lateCreator(lab);
        const view = process.view(await process.explore({ workers: 3 }));
        expect(view.autonomy?.status).toBe('Finished');
        const creation = view.attempts.find(({ effect }) => effect === 'create');
        expect(creation).toMatchObject({ status: 'Observed', reason: 'reconciled' });
        const stale = view.autonomy?.workers.filter((worker) => worker.stale > 0);
        expect(stale).toMatchObject([{ id: creation?.workerId, stale: 1 }]);
        const back = returned();
        const again = view.attempts.filter(
            ({ workerId, startedAt }) => workerId === creation?.workerId && startedAt > back
        );
        expect(again.length).toBeGreaterThan(0);
        expect(lab.site.created).toHaveLength(1);
        expect(lab.site.remaining).toEqual([]);
    });
});

/** Fails the readings that `missed` picks. They are counted from 1 once `after` items exist. */
function blink(lab: Lab, missed: (reading: number) => boolean, after = 0): void {
    const browser = lab.site.browser.bind(lab.site);
    let readings = 0;
    lab.site.browser = () => {
        const page = browser();
        const observe = page.observe.bind(page);
        page.observe = async () => {
            const observation = await observe();
            if (lab.site.created.length >= after && missed(++readings))
                throw new Error('observation-failed');
            return observation;
        };
        return page;
    };
}

describe('a page that cannot be read for a moment', () => {
    it('is read again before anything is given up', async () => {
        await using lab = await Lab.create();
        blink(lab, (reading) => reading % 3 === 0);
        const process = lab.process();
        const view = process.view(await process.explore());
        expect(view.autonomy?.status).toBe('Finished');
        expect(view.attempts.filter(({ reason }) => reason === 'observation-failed')).toEqual([]);
        expect(view.diagnostics).not.toContain('observation-failed');
        expect(lab.site.remaining).toEqual([]);
    });
    it('does not hide a created record from the cleanup', async () => {
        await using lab = await Lab.create();
        // The first reading shows the creation itself, the next two belong to its lookup.
        blink(lab, (reading) => reading === 2 || reading === 3, 1);
        const process = lab.process();
        const view = process.view(await process.explore());
        expect(view.diagnostics).toEqual(
            expect.arrayContaining(['observation-failed', 'record-not-found'])
        );
        expect(view.autonomy?.resources).toMatchObject([{ cleanup: { status: 'Cleaned' } }]);
        expect(lab.site.created).toHaveLength(1);
        expect(lab.site.remaining).toEqual([]);
    });
});

async function spend(maxActions: number, workers: number) {
    await using lab = await Lab.create();
    const process = lab.process();
    const view = process.view(await process.explore({ maxActions, workers }));
    const { created, remaining } = lab.site;
    return { used: view.run.used, created: created.length, remaining };
}
describe('a budget that ends soon after a change', () => {
    // Every budget is a run of its own, so a slow disk never has to store all of them in one test.
    const budgets = Array.from({ length: 56 }, (_, index) => 8 + index);
    describe.each([1, 4])('with %i workers', (workers) => {
        it.each(budgets)(
            'BUSY-COMPUTER-03 never leaves a record behind after %i actions',
            async (maxActions) => {
                const { used, created, remaining } = await spend(maxActions, workers);
                expect(remaining).toEqual([]);
                expect(used).toBeLessThanOrEqual(maxActions);
                expect(created).toBeLessThanOrEqual(1);
            }
        );
        it.each([
            [8, 0],
            [63, 1],
        ])(
            'BUSY-COMPUTER-03 has room for a record only in a large budget: %i actions, %i records',
            async (maxActions, records) => {
                expect(await spend(maxActions, workers)).toMatchObject({ created: records });
            }
        );
    });
});

describe('a run without limits', () => {
    // The other tests cap every run.
    const endless = { unlimited: true, maxActions: undefined, maxDurationMs: undefined } as const;
    it('takes a break when the service wants fewer requests, and finishes later', async () => {
        await using lab = await Lab.create();
        lab.site.topics = 26;
        const first = refusedAfter(lab, 20);
        const receipt = await first.explore(endless);
        expect(receipt).toMatchObject({ status: 'Paused', stopReason: null });
        expect(first.view(receipt).diagnostics).toContain('rate-limited');
        const { runId } = receipt;
        const early = await finish(lab, { runId });
        expect(early.run.lifecycle?.status).toBe('Paused');
        lab.site.refusing = false;
        const view = await finish(lab, { runId });
        expect(view.run.lifecycle?.status).toBe('Finished');
        expect(view.pending.filter(({ reason }) => reason === 'rate-limited')).toEqual([]);
        expect(topics(view)).toBe(26);
        expect(lab.site.remaining).toEqual([]);
    });
    it('ends for good when it has limits', async () => {
        await using lab = await Lab.create();
        const receipt = await refusedAfter(lab, 10).explore();
        expect(receipt).toMatchObject({ status: 'Finished', stopReason: 'RateLimited' });
    });
    it('still keeps to a single limit that the user sets', async () => {
        await using lab = await Lab.create();
        const receipt = await lab.process().explore({ ...endless, maxActions: 5 });
        expect(receipt).toMatchObject({ stopReason: 'ActionLimit' });
    });
    it('lets the user sign in at once instead of after all public work', async () => {
        await using lab = await shop();
        lab.site.topics = 26;
        const process = lab.process();
        const receipt = await process.explore({
            login: undefined,
            mode: 'interactive',
            ...endless,
            workers: 1,
        });
        expect(receipt.status).toBe('Finished');
        const { attempts } = process.view(receipt);
        expect(attempts.findIndex(({ role }) => role === 'member')).toBeLessThan(5);
    });
    it('opens every public page as a member too', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const view = process.view(await process.explore(endless));
        const templates = (role?: string) => [
            ...new Set(view.states.filter((s) => s.role === role).map((s) => s.template)),
        ];
        expect(templates()).toEqual(expect.arrayContaining(['/items', '/help', '/desk']));
        expect(templates('member')).toEqual(expect.arrayContaining(['/items', '/help', '/desk']));
    });
    it('uses the time until the user answers for all public work', async () => {
        await using lab = await shop();
        lab.site.topics = 26;
        const process = lab.process();
        const receipt = await process.explore({ login: undefined, ...endless });
        expect(receipt).toMatchObject({ status: 'Waiting', openRequests: 1 });
        expect(topics(process.view(receipt))).toBe(26);
    });
});

describe('a record with a page of its own', () => {
    it('counts as cleaned up although that page is gone with it', async () => {
        await using lab = await Lab.create();
        lab.site.details = true;
        const process = lab.process();
        const view = process.view(await process.explore());
        const [resource] = view.autonomy?.resources ?? [];
        const place = view.states.find(({ id }) => id === resource?.location.stateId);
        // The run changed the record there, so this is where it was last seen.
        expect(place?.observation.url).toContain('/items/');
        expect(resource?.cleanup).toMatchObject({ status: 'Cleaned', reason: null });
        expect(lab.site.remaining).toEqual([]);
        expect(lab.site.human).toHaveLength(2);
    });
});

describe('where the tests keep their data', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });
    it.each([
        ['no folder', undefined],
        ['an empty name', ''],
    ])('BUSY-COMPUTER-05 is the temporary folder of the system for %s', async (_, value) => {
        vi.stubEnv('ADE_TEST_DATA_DIR', value);
        await using lab = await Lab.create();
        expect(path.dirname(lab.root)).toBe(path.resolve(tmpdir()));
    });
    it('BUSY-COMPUTER-05 is the chosen folder, which stays when the data is removed', async () => {
        await using outer = await Lab.create();
        vi.stubEnv('ADE_TEST_DATA_DIR', outer.root);
        let root = '';
        {
            await using lab = await Lab.create();
            root = lab.root;
            expect(path.dirname(root)).toBe(outer.root);
            await lab.process().explore({ maxActions: 5 });
            expect(existsSync(path.join(root, 'ade.sqlite'))).toBe(true);
        }
        expect(existsSync(root)).toBe(false);
        expect(existsSync(outer.root)).toBe(true);
    });
    it('BUSY-COMPUTER-05 is never another folder when the chosen one is missing', async () => {
        await using outer = await Lab.create();
        vi.stubEnv('ADE_TEST_DATA_DIR', path.join(outer.root, 'missing'));
        await expect(Lab.create()).rejects.toMatchObject({ code: 'ENOENT' });
    });
    it.each(['the system', 'the user'])(
        'BUSY-COMPUTER-06 every commit is synced in a folder chosen by %s',
        async (who) => {
            await using outer = await Lab.create();
            vi.stubEnv('ADE_TEST_DATA_DIR', who === 'the user' ? outer.root : undefined);
            await using lab = await Lab.create();
            const exec = vi.spyOn(DatabaseSync.prototype, 'exec');
            lab.process();
            const [db] = exec.mock.contexts;
            exec.mockRestore();
            if (!(db instanceof DatabaseSync)) throw new Error('No database');
            expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
            expect(db.prepare('PRAGMA synchronous').get()).toEqual({ synchronous: 2 });
        }
    );
});
