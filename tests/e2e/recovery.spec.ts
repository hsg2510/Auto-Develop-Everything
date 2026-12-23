import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { ReportView } from '@ade/contracts';
import {
    oracleSha256,
    recoveryScenarios,
    scoreRecovery,
    type RecoveryResult,
    type RecoveryScenarioId,
} from '@ade/evaluator';
import { Terminal, type CrashPoint } from './support/terminal.js';

// Enough for the public pages, the sign-in, one project with a task and their removal.
const budget = ['--max-actions', '130'];
const parallel = 6;
type Scenario = (terminal: Terminal) => Promise<void>;

/** What must hold after every interruption, whatever caused it. */
function sound({ portal }: Terminal, view: ReportView): void {
    expect(portal.duplicates(), 'records created twice').toBe(0);
    expect(portal.humanChanges(), 'records of others changed').toBe(0);
    expect(portal.violations()).toEqual([]);
    expect(view.run.used).toBe(view.attempts.length);
    expect(view.run.used).toBeLessThanOrEqual(view.run.limits.maxActions);
    const open = view.attempts.filter(({ status }) => /^(?:Reserved|Dispatching)$/u.test(status));
    expect(open).toEqual([]);
}
const creations = (view: ReportView) =>
    view.attempts.filter(({ effect, role }) => effect === 'create' && role === 'member');
const recoveries = (view: ReportView) => view.autonomy?.recoveries ?? [];
const usable = (view: ReportView) => new Set(view.features.map(({ name }) => name));

async function resume(terminal: Terminal, ...options: string[]): Promise<ReportView> {
    const answer = await terminal.ask(['resume', terminal.runId, ...options]);
    const view = await terminal.view(answer);
    sound(terminal, view);
    return view;
}
async function crashAt(terminal: Terminal, crash: CrashPoint): Promise<void> {
    const { signal } = await terminal.explore(budget, { crash }).exit;
    expect(signal).toBe('SIGKILL');
}
/** Pauses the run from a second terminal after the member has done the given number of steps. */
async function pauseAfter(terminal: Terminal, steps: number): Promise<void> {
    const run = terminal.explore(budget);
    await terminal.until('member steps', run.process, () => {
        const own = terminal.attempts().filter(({ role }) => role === 'member');
        return own.length >= steps;
    });
    const answer = await terminal.ask(['pause', terminal.runId]);
    expect(answer.status).toBe('Paused');
    expect(terminal.read(await run.exit).status).toBe('Paused');
}
/** Lets every commit that a trigger matches fail, and expects the process to give up. */
async function failCommits(terminal: Terminal, event: string, condition: string): Promise<void> {
    const run = terminal.explore(budget);
    await terminal.until('member session', run.process, () =>
        terminal.attempts().some(({ role }) => role === 'member')
    );
    terminal.change(`CREATE TRIGGER broken BEFORE INSERT ON ${event} WHEN ${condition}
        BEGIN SELECT RAISE(ABORT, 'disk failure'); END`);
    const { code } = await run.exit;
    expect(code).toBe(1);
    terminal.change('DROP TRIGGER broken');
}
function removed({ portal }: Terminal): void {
    expect(portal.created()).toBeGreaterThan(0);
    expect(portal.remaining(), 'own records left behind').toBe(0);
}

const scenarios: Readonly<Record<RecoveryScenarioId, Scenario>> = {
    'reserved-kill': async (terminal) => {
        await crashAt(terminal, 'reserved');
        expect(terminal.portal.created()).toBe(0);
        const view = await resume(terminal);
        const [first, second] = creations(view);
        expect(first).toMatchObject({ status: 'Rejected', reason: 'not-dispatched' });
        expect(second).toMatchObject({ status: 'Observed', actionId: first?.actionId });
        removed(terminal);
    },
    'dispatching-kill': async (terminal) => {
        await crashAt(terminal, 'dispatching');
        const view = await resume(terminal);
        const [only, ...others] = creations(view);
        // Nothing was found on the service, so the question goes to the user instead.
        expect(only).toMatchObject({ status: 'Unknown' });
        expect(others).toEqual([]);
        expect(terminal.portal.created()).toBe(0);
        const after = view.attempts.slice(view.attempts.findIndex(({ id }) => id === only?.id) + 1);
        expect(after[0]?.kind).toBe('reconcile');
        expect(view.autonomy?.interventions).toContainEqual(
            expect.objectContaining({ kind: 'UncertainWrite', status: 'Waiting' })
        );
    },
    'after-browser-action-kill': async (terminal) => {
        await crashAt(terminal, 'acted');
        expect(terminal.portal.created()).toBe(1);
        const view = await resume(terminal);
        const [first] = creations(view);
        expect(first).toMatchObject({ status: 'Observed', reason: 'reconciled' });
        expect(view.autonomy?.resources[0]).toMatchObject({ attemptId: first?.id });
        removed(terminal);
    },
    'created-before-commit-kill': async (terminal) => {
        const hold = terminal.portal.holdNextCreate();
        const run = terminal.explore(budget);
        const marker = await Promise.race([hold.stored, run.exit.then(() => null)]);
        expect(marker).not.toBeNull();
        run.process.kill('SIGKILL');
        const { signal } = await run.exit;
        expect(signal).toBe('SIGKILL');
        hold.release();
        const view = await resume(terminal);
        const [first] = creations(view);
        expect(first).toMatchObject({ marker, status: 'Observed', reason: 'reconciled' });
        removed(terminal);
    },
    'sqlite-transaction-failure': async (terminal) => {
        await failCommits(terminal, 'outbox', 'true');
        const [run] = terminal.query('SELECT revision FROM run');
        for (const table of ['outbox', 'ledger'])
            expect(terminal.query(`SELECT count(*) AS n FROM ${table}`)).toEqual([
                { n: run?.['revision'] },
            ]);
        expect(terminal.query('PRAGMA foreign_key_check')).toEqual([]);
        await resume(terminal);
        removed(terminal);
    },
    'evidence-saved-commit-failure': async (terminal) => {
        const kind = `json_extract(payload,'$.effect')||json_extract(payload,'$.role')`;
        const source = `SELECT ${kind} FROM attempt WHERE id=NEW.attempt_id`;
        await failCommits(terminal, 'transition', `(${source})='createmember'`);
        const known = new Set(
            terminal.query('SELECT path FROM evidence').map((row) => row['path'])
        );
        const files = await readdir(terminal.root, { recursive: true });
        const saved = files.filter((file) => /evidence.*\.(?:json|png)$/u.test(file));
        const orphans = saved.filter((file) => ![...known].some((p) => file.endsWith(String(p))));
        expect(orphans.length).toBeGreaterThan(0);
        const view = await resume(terminal);
        expect(creations(view)[0]).toMatchObject({ status: 'Observed', reason: 'reconciled' });
        const claimed = JSON.stringify(view);
        for (const file of orphans) expect(claimed).not.toContain(path.basename(file));
        removed(terminal);
    },
    'corrupted-checkpoint': async (terminal) => {
        await pauseAfter(terminal, 12);
        const newest = 'SELECT max(seq) FROM checkpoint';
        const [{ seq } = {}] = terminal.query(`SELECT seq FROM checkpoint WHERE seq=(${newest})`);
        terminal.change(`UPDATE checkpoint SET payload=replace(payload,'read','tampered')
            WHERE seq=(${newest})`);
        const view = await resume(terminal);
        const [recovery] = recoveries(view);
        expect(recovery?.discarded).toHaveLength(1);
        expect(recovery?.checkpointSeq).toBeLessThan(Number(seq));
        removed(terminal);
    },
    'session-expired': async (terminal) => {
        const { portal } = terminal;
        const steps = () => terminal.attempts().filter(({ role }) => role === 'member').length;
        await pauseAfter(terminal, 6);
        // The service forgets the session once between two processes and once under a live one.
        expect(portal.expireSessions()).toBeGreaterThan(0);
        const before = steps();
        const run = terminal.launch(['resume', terminal.runId]);
        // With a record on the service, the run has to notice it at the latest when it cleans up.
        await terminal.until(
            'a new record',
            run.process,
            () => portal.created() > 0 && steps() > before + 3
        );
        expect(portal.expireSessions()).toBeGreaterThan(0);
        const expired = steps();
        const view = await terminal.view(terminal.read(await run.exit));
        sound(terminal, view);
        const ledger = terminal
            .query('SELECT payload FROM ledger ORDER BY seq')
            .map(({ payload }) => String(payload));
        const reported = ledger.flatMap((entry) =>
            Array.from(entry.matchAll(/"status":"(Valid|Expired)","method":"([a-z-]+)"/gu), (m) =>
                m.slice(1).join(' ')
            )
        );
        expect(reported).toEqual([
            'Valid test-account',
            'Valid test-account',
            'Expired test-account',
            'Valid test-account',
        ]);
        expect(steps()).toBeGreaterThan(expired);
        removed(terminal);
    },
    'policy-changed': async (terminal) => {
        await pauseAfter(terminal, 6);
        const view = await resume(terminal, '--allow', 'input,unknown');
        expect(view.scope.allow.toSorted()).toEqual(['input', 'read', 'ui', 'unknown']);
        const revoked = view.autonomy?.amendments.filter(({ change }) => change === 'revoke');
        expect(revoked?.map(({ effect }) => effect).toSorted()).toEqual([
            'create',
            'delete',
            'update',
        ]);
        expect(creations(view)).toEqual([]);
        expect(terminal.portal.created()).toBe(0);
        expect(usable(view)).toContain('프로젝트 만들기');
    },
    'target-screen-changed': async (terminal) => {
        await pauseAfter(terminal, 3);
        const before = terminal.attempts().length;
        terminal.portal.renameTarget('장비 목록', '비품 목록');
        const view = await resume(terminal);
        const names = new Map(
            view.states
                .flatMap(({ observation }) => observation.actions)
                .map(({ id, name }) => [id, name])
        );
        const pressed = view.attempts.slice(before).map(({ actionId }) => names.get(actionId));
        expect(pressed).toContain('비품 목록');
        expect(pressed).not.toContain('장비 목록');
        removed(terminal);
    },
    'duplicate-resume': async (terminal) => {
        await pauseAfter(terminal, 6);
        const { runId } = terminal;
        const exits = await Promise.all(
            [1, 2].map(async () => terminal.launch(['resume', runId]).exit)
        );
        const refused = exits.filter(({ code }) => code !== 0);
        expect(refused).toHaveLength(1);
        expect(refused[0]?.stderr).toContain('다른 프로세스가 이 실행을 진행하고 있습니다');
        const winner = exits.find(({ code }) => code === 0);
        if (!winner) throw new Error('Nobody resumed the run');
        const view = await terminal.view(terminal.read(winner));
        sound(terminal, view);
        expect(recoveries(view)).toHaveLength(1);
        removed(terminal);
    },
};

async function attempt(id: RecoveryScenarioId): Promise<RecoveryResult> {
    await using terminal = await Terminal.open();
    try {
        await scenarios[id](terminal);
        return { id, passed: true };
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return { id, passed: false, reason: reason.slice(0, 2000) };
    }
}

test('the CLI recovers from eleven interruptions without repeating a change', async () => {
    const chosen = process.env['ADE_SCENARIO']?.split(',');
    const waiting = recoveryScenarios
        .map(({ id }) => id)
        .filter((id) => !chosen || chosen.includes(id));
    const results: RecoveryResult[] = [];
    const work = async () => {
        for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
            const started = Date.now();
            const result = await attempt(id);
            results.push(result);
            const seconds = String(Math.round((Date.now() - started) / 1000));
            process.stdout.write(`    ${result.passed ? 'ok' : 'FAILED'} ${id} ${seconds}s\n`);
        }
    };
    await Promise.all(Array.from({ length: parallel }, async () => work()));
    const score = scoreRecovery(results);
    // A selection of scenarios is no measurement, so it leaves the stored one alone.
    if (!chosen) {
        const report = { oracleSha256: await oracleSha256('portal-oracle'), results, score };
        await mkdir('.ade/benchmark', { recursive: true });
        await writeFile('.ade/benchmark/recovery.json', JSON.stringify(report, null, 4) + '\n');
    }
    expect(score.failed).toEqual([]);
    if (!chosen) expect(score).toMatchObject({ success: { rate: 1 }, missing: [] });
});
