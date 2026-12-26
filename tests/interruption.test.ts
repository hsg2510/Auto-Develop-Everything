import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';
import type { InterventionRecord, ReportView } from '@ade/contracts';
import { Lab, type FakeProcess } from './support/lab.js';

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
async function resumed(lab: Lab): Promise<ReportView> {
    const process = lab.process();
    return process.view(await process.resume({ runId: idOf(lab) }));
}
function only(process: FakeProcess, runId: string): InterventionRecord {
    const [request, ...others] = process.requests(runId).requests;
    if (!request || others.length > 0) throw new Error('Expected one request');
    return request;
}
/** The control was enabled, used once at least, and its result was seen. */
function opened(view: ReportView, name: string): boolean {
    const ids = new Set(
        view.states
            .flatMap(({ observation }) => observation.actions)
            .filter((action) => action.name === name && !action.disabled)
            .map(({ id }) => id)
    );
    return view.attempts.some((a) => ids.has(a.actionId) && a.status === 'Observed');
}

const patience = { timeout: 10_000, interval: 50 } as const;
const declined = { role: 'member', account: 'primary', policy: 'never' } as const;

describe('a condition that somebody else meets', () => {
    it('asks for an approval at once and uses the control after a verified recheck', async () => {
        await using lab = await Lab.create();
        lab.site.archive = 'pending';
        const first = lab.process();
        const receipt = await first.explore({ login: declined });
        expect(receipt.status).toBe('Waiting');
        const request = only(first, receipt.runId);
        expect(request).toMatchObject({ kind: 'ApprovalRequired', status: 'Waiting' });
        const { attempts } = first.view(receipt);
        const before = attempts.filter(({ startedAt }) => startedAt < request.createdAt);
        expect(before.length).toBeLessThan(attempts.length / 2);

        const early = await lab.process().resolve(request.id, 'recheck');
        expect(early.requests).toMatchObject([{ status: 'Waiting' }]);
        lab.site.archive = 'open';
        const answered = await lab.process().resolve(request.id, 'recheck');
        expect(answered.requests).toMatchObject([{ status: 'Resolved' }]);
        const view = await resumed(lab);
        expect(view.autonomy?.status).toBe('Finished');
        expect(opened(view, 'Open archive')).toBe(true);
    });
    it('uses the link to a closed page again once access was granted', async () => {
        await using lab = await Lab.create();
        lab.site.vault = 'closed';
        const first = lab.process();
        const receipt = await first.explore({ login: declined });
        expect(receipt.status).toBe('Waiting');
        const request = only(first, receipt.runId);
        expect(request).toMatchObject({ kind: 'PermissionRequired', status: 'Waiting' });
        lab.site.vault = 'open';
        const answered = await lab.process().resolve(request.id, 'recheck');
        expect(answered.requests).toMatchObject([{ status: 'Resolved' }]);
        const resolvedAt = answered.requests[0]?.history.at(-1)?.at ?? Infinity;
        const view = await resumed(lab);
        expect(view.autonomy?.status).toBe('Finished');
        expect(opened(view, 'Show ledger')).toBe(true);
        const [blocked] = request.affected;
        const again = view.attempts.filter(
            ({ actionId, from, startedAt }) =>
                actionId === blocked?.actionId &&
                from === blocked.stateId &&
                startedAt >= resolvedAt
        );
        // It is known work by now, so it never counts as explored twice.
        expect(again.length).toBeGreaterThan(0);
        expect(again.every((a) => a.kind === 'replay' && a.status === 'Observed')).toBe(true);
    });
    it('keeps the requests of two roles apart', async () => {
        await using lab = await Lab.create();
        lab.site.archive = 'pending';
        const process = lab.process();
        const view = process.view(await process.explore());
        const requests = view.autonomy?.interventions ?? [];
        const needs = view.autonomy?.requirements ?? [];
        expect(requests).toHaveLength(2);
        expect(new Set(needs.map(({ requestId }) => requestId)).size).toBe(2);
    });
    it('accepts a new answer after a check was cut off', async () => {
        await using lab = await Lab.create();
        lab.site.archive = 'pending';
        const first = lab.process();
        const { runId } = await first.explore({ login: declined });
        const { id } = only(first, runId);
        const broken = lab.process({
            probe: (boundary) => {
                if (boundary === 'reserved') broken.kill();
            },
        });
        await expect(broken.resolve(id, 'recheck')).rejects.toThrow('Killed');
        const deferred = await lab.process().resolve(id, 'defer');
        expect(deferred.requests).toMatchObject([{ status: 'Deferred' }]);
        const view = await resumed(lab);
        expect(view.autonomy?.status).toBe('Finished');
    });
});

function ticketNeed(view: ReportView) {
    return view.autonomy?.requirements.find(({ subject }) => subject === 'ticket');
}

describe('data that a control needs', () => {
    it('is not asked for while another worker is still confirming that it created it', async () => {
        await using lab = await Lab.create();
        lab.site.report = true;
        lab.site.latencyMs = 3;
        lab.site.lookupMs = 400;
        const process = lab.process();
        const view = process.view(await process.explore({ workers: 4, login: declined }));
        expect(view.autonomy?.interventions).toEqual([]);
        expect(ticketNeed(view)).toMatchObject({ status: 'Satisfied', source: 'synthetic' });
        expect(opened(view, 'Open report')).toBe(true);
        expect(view.autonomy?.status).toBe('Finished');
        expect(lab.site.remaining).toEqual([]);
    });
    it('withdraws the question once the run has provided the data itself', async () => {
        await using lab = await Lab.create();
        lab.site.report = true;
        const process = lab.process();
        const run = process.explore({
            mode: 'interactive',
            allow: ['input', 'delete'],
            login: declined,
        });
        const asked = () => process.requests(idOf(lab));
        await vi.waitFor(() => {
            expect(asked().status).toBe('Waiting');
        }, patience);
        const permission = asked().requests.find(({ kind }) => kind === 'WriteConfirmation');
        expect(asked().requests.map(({ kind }) => kind)).toContain('DataRequired');
        const answer = lab.process().resolve(permission?.id ?? '', 'approve');
        await vi.waitFor(() => {
            const data = asked().requests.find(({ kind }) => kind === 'DataRequired');
            expect(data?.status).toBe('Resolved');
        }, patience);
        await answer;
        await lab.process().stop(idOf(lab), 'cancel');
        const view = process.view(await run);
        const request = view.autonomy?.interventions.find(({ kind }) => kind === 'DataRequired');
        expect(request?.history.map(({ to, actor }) => [to, actor])).toEqual([
            ['Waiting', 'agent'],
            ['Rechecking', 'verifier'],
            ['Resolved', 'verifier'],
        ]);
        expect(ticketNeed(view)).toMatchObject({ status: 'Satisfied', source: 'synthetic' });
        expect(opened(view, 'Open report')).toBe(true);
    });
    it('is still asked for when nobody can create it', async () => {
        await using lab = await Lab.create();
        lab.site.report = true;
        const process = lab.process();
        const receipt = await process.explore({ allow: ['input'], workers: 4, login: declined });
        expect(receipt.status).toBe('Waiting');
        expect(only(process, receipt.runId)).toMatchObject({ kind: 'DataRequired' });
    });
});

/** Three workers that found everything except the archive, which nobody has approved yet. */
async function waiting(lab: Lab) {
    lab.site.archive = 'pending';
    const process = lab.process();
    const run = process.explore({ mode: 'interactive', workers: 3, login: declined });
    await vi.waitFor(() => {
        expect(process.requests(idOf(lab)).status).toBe('Waiting');
    }, patience);
    return { process, run };
}

describe('an open process that waits for answers', () => {
    it.each([
        ['pause', 'Paused'],
        ['cancel', 'Finished'],
    ] as const)('obeys %s whichever worker reads it', async (how, status) => {
        for (let round = 0; round < 3; round++) {
            await using lab = await Lab.create();
            const { run } = await waiting(lab);
            expect(await lab.process().stop(idOf(lab), how)).toMatchObject({ status });
            expect(await run).toMatchObject({ status });
        }
    });
    it('goes on in the same process once the condition holds', async () => {
        await using lab = await Lab.create();
        const { process, run } = await waiting(lab);
        const { id } = only(process, idOf(lab));
        const early = await lab.process().resolve(id, 'recheck');
        expect(early.requests).toMatchObject([{ status: 'Waiting' }]);
        lab.site.archive = 'open';
        const answered = await lab.process().resolve(id, 'recheck');
        expect(answered.requests).toMatchObject([{ status: 'Resolved' }]);
        const view = process.view(await run);
        expect(view.autonomy?.status).toBe('Finished');
        expect(opened(view, 'Open archive')).toBe(true);
    });
    // Chance decides which worker takes an answer, so this runs several times.
    it.each([1, 2, 3, 4])(
        'reads the screen again when its memory says that the control is still locked (%i)',
        async () => {
            await using lab = await Lab.create();
            // The clock stands still, so every worker trusts what it saw before the approval.
            let time = Date.now();
            lab.now = () => time;
            const { process, run } = await waiting(lab);
            const { id } = only(process, idOf(lab));
            const recheck = async () => {
                // An answer is recognized by its later time.
                time++;
                await lab.process().resolve(id, 'recheck');
            };
            // Any of the workers may take an answer. Afterwards it stands on the locked screen.
            for (let early = 0; early < 6; early++) await recheck();
            lab.site.archive = 'open';
            await recheck();
            const view = process.view(await run);
            expect(view.autonomy?.status).toBe('Finished');
            expect(opened(view, 'Open archive')).toBe(true);
        }
    );
    it('checks two answers to the same request one after the other', async () => {
        await using lab = await Lab.create();
        const { process, run } = await waiting(lab);
        const { id } = only(process, idOf(lab));
        lab.site.latencyMs = 20;
        const [, deferred] = await Promise.all([
            lab.process().resolve(id, 'recheck'),
            lab.process().resolve(id, 'defer'),
        ]);
        expect(deferred.requests).toMatchObject([{ status: 'Deferred' }]);
        expect(await run).toMatchObject({ status: 'Finished' });
    });
});

describe('a change that is cut off', () => {
    it('renews a session that ended with the change and links the stored record', async () => {
        await using lab = await Lab.create();
        lab.site.privateItems = true;
        lab.site.expireNext = true;
        const process = lab.process();
        const view = process.view(await process.explore());
        expect(lab.site.expireNext).toBe(false);
        expect(view.autonomy?.status).toBe('Finished');
        const creation = view.attempts.find(({ effect }) => effect === 'create');
        expect(creation).toMatchObject({ status: 'Observed', reason: 'reconciled' });
        expect(lab.site.created).toHaveLength(1);
        expect(lab.site.remaining).toEqual([]);
    });
    it('does not take an unreachable screen for a finished deletion', async () => {
        await using lab = await Lab.create();
        lab.site.failNextDeletion = true;
        const process = lab.process();
        const view = process.view(await process.explore());
        expect(lab.site.failNextDeletion).toBe(false);
        expect(lab.site.remaining).toHaveLength(1);
        expect(view.autonomy?.resources).toHaveLength(1);
        expect(view.autonomy?.resources[0]?.cleanup.status).not.toBe('Cleaned');
    });
    it('recognizes its own deletion after the process died before checking it', async () => {
        await using lab = await Lab.create();
        const first = lab.process({
            probe: (boundary) => {
                const deleted = lab.site.log.some((entry) => entry.startsWith('delete '));
                if (boundary === 'committed' && deleted) first.kill();
            },
        });
        await expect(first.explore()).rejects.toThrow('Killed');
        const view = await resumed(lab);
        expect(view.autonomy?.resources).toMatchObject([{ cleanup: { status: 'Cleaned' } }]);
        expect(lab.site.remaining).toEqual([]);
    });
});

it('keeps an uncertain change open when its worker stalls during the lookup', async () => {
    await using lab = await Lab.create();
    lab.site.loseNext = 'after';
    let stalls = 0;
    const browser = lab.site.browser.bind(lab.site);
    lab.site.browser = () => {
        const page = browser();
        const open = page.open.bind(page);
        page.open = async (...how) => {
            // The first page after the creation belongs to its lookup.
            const looking = lab.site.created.length === 1 && stalls === 0;
            if (looking) stalls++;
            await delay(looking ? 700 : 0);
            return open(...how);
        };
        return page;
    };
    lab.site.latencyMs = 5;
    const process = lab.process({ leaseMs: 300 });
    const view = process.view(await process.explore({ workers: 3 }));
    expect(stalls).toBe(1);
    expect(view.autonomy?.workers.some(({ stale }) => stale > 0)).toBe(true);
    const creation = view.attempts.find(({ effect }) => effect === 'create');
    expect(creation).toMatchObject({ status: 'Observed', reason: 'reconciled' });
    expect(lab.site.created).toHaveLength(1);
    expect(lab.site.remaining).toEqual([]);
});
it('drops commands that a previous process never read', async () => {
    await using lab = await Lab.create();
    let count = 0;
    const first = lab.process({
        probe: (boundary) => {
            if (boundary === 'reserved' && ++count === 20) first.kill();
        },
    });
    await expect(first.explore()).rejects.toThrow('Killed');
    lab.process().store.submit(
        { serviceId: 'shop', runId: idOf(lab) },
        { type: 'pause' },
        Date.now()
    );
    const view = await resumed(lab);
    expect(view.autonomy?.status).toBe('Finished');
});
