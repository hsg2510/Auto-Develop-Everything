import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { ActionSpec, ReportView } from '@ade/contracts';
import {
    applicablePaths,
    compareRuns,
    evaluateAutonomy,
    evaluatePortal,
    oracleSha256,
    portalVersion,
    recordedPortalPath,
    type PortalExam,
    type PortalReplay,
    type ReplayResult,
} from '@ade/evaluator';
import { startPortal } from '@ade/fixture-web';
import { Terminal } from '../e2e/support/terminal.js';

type Account = 'member' | 'staff';
const reports = '.ade/benchmark/portal';
interface Outcome {
    readonly view: ReportView;
    readonly score: Awaited<ReturnType<typeof evaluatePortal>>;
    readonly autonomy: ReturnType<typeof evaluateAutonomy>;
    readonly replays: readonly ReplayResult[];
}

/** The first region of a context as a person would find it on the page. */
function region(page: Page, context: string) {
    const [first = ''] = context.split(' / ');
    if (first.startsWith('nav')) return page.getByRole('navigation');
    if (!first.startsWith('section ')) return page.locator('body');
    const heading = page.getByRole('heading', { name: first.slice(8), exact: true });
    return page.locator('section').filter({ has: heading });
}
/** Performs one step of the report the way a person would, with the value the run typed. */
async function perform(page: Page, action: ActionSpec, typed: string | undefined): Promise<void> {
    const { name, context, role, kind, option } = action;
    const place = region(page, context);
    const label = { name, exact: true };
    switch (kind) {
        case 'click': {
            const type = role === 'link' || role === 'tab' || role === 'checkbox' ? role : 'button';
            await place.getByRole(type, label).first().click();
            return;
        }
        case 'fill': {
            if (typed === undefined) throw new Error('No recorded input for ' + name);
            await place.getByLabel(name, { exact: true }).first().fill(typed);
            return;
        }
        case 'select': {
            const choice = option === undefined ? (typed ?? '') : { label: option };
            await place.getByRole('combobox', label).first().selectOption(choice);
            return;
        }
        case 'hover':
        case 'press':
        case 'scroll': {
            throw new Error('Unexpected step: ' + kind);
        }
    }
}
/** Repeats a recorded path in a new browser on a new service that meets its precondition. */
async function reproduce(
    browser: Browser,
    view: ReportView,
    flow: PortalReplay,
    exam: PortalExam
): Promise<ReplayResult> {
    const { target, needs, expected } = flow;
    const route = recordedPortalPath(view, flow, exam);
    if (!route) return { target, passed: false, reason: 'No recorded path and effect' };
    await using portal = await startPortal().then((site) =>
        Object.assign(site, { [Symbol.asyncDispose]: site.close })
    );
    if (needs === 'vault-grant') portal.grantVault();
    if (needs === 'approval') portal.approveRequest();
    const { id, secret } =
        portal.accounts[Object.keys(exam.roles).includes('staff') ? 'staff' : 'member'];
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    try {
        await page.goto(new URL('projects', portal.url).href);
        await page.getByLabel('아이디').fill(id);
        await page.getByLabel('비밀번호').fill(secret);
        await page.getByRole('button', { name: '아이디로 로그인' }).click();
        if (needs === 'own-project') {
            await page.getByLabel('프로젝트 이름').fill('재현 확인');
            await page.getByLabel('참여 인원').fill('2');
            await page.getByRole('button', { name: '프로젝트 만들기' }).click();
            await page.getByText('프로젝트를 만들었습니다.').waitFor();
        }
        await page.goto(portal.url);
        for (const action of route) {
            const own = view.attempts.findLast(
                (a) => a.actionId === action.id && a.input !== undefined
            );
            await perform(page, action, own?.input?.value);
        }
        await page.getByText(expected, { exact: true }).waitFor();
        return { target, passed: true };
    } catch (error) {
        const reason = error instanceof Error ? error.message.slice(0, 450) : 'Replay error';
        return { target, passed: false, reason };
    } finally {
        await page.close();
    }
}

/** A curator and an administrator who answer as soon as the run asks for them. */
async function attend(terminal: Terminal, done: () => boolean): Promise<void> {
    const { portal } = terminal;
    const answers = {
        PermissionRequired: portal.grantVault,
        ApprovalRequired: portal.approveRequest,
    };
    const answered = new Set<string>();
    while (!done()) {
        await delay(500);
        for (const [kind, meet] of Object.entries(answers)) {
            const sql = "SELECT request_id FROM intervention WHERE kind=? AND status='Waiting'";
            const [row] = answered.has(kind) || done() ? [] : terminal.query(sql, kind);
            if (row === undefined) continue;
            answered.add(kind);
            meet();
            await terminal.ask(['resolve', String(row['request_id']), '--recheck']);
        }
    }
}
async function explore(
    browser: Browser,
    account: Account,
    options: readonly string[],
    { attended, name }: { attended: boolean; name: string }
): Promise<Outcome> {
    await using terminal = await Terminal.open();
    const { portal } = terminal;
    const run = terminal.explore(['--login-role', account, ...options], { account }, '');
    let ended = false;
    const exit = run.exit.finally(() => {
        ended = true;
    });
    if (attended) {
        await terminal.until('first screen', run.process, () => terminal.attempts().length > 0);
        await attend(terminal, () => ended);
    }
    const receipt = terminal.read(await exit);
    const view = await terminal.view(receipt);
    const exam: PortalExam = {
        roles: { guest: 'anonymous', [account]: account },
        conditions: attended ? ['own-project', 'vault-grant', 'approval'] : ['own-project'],
    };
    const replays: ReplayResult[] = [];
    if (attended)
        for (const flow of applicablePaths(exam))
            replays.push(await reproduce(browser, view, flow, exam));
    const folder = path.join(terminal.root, view.serviceId, view.runId);
    // Kept for reading. The rest of the temporary folder, with its sessions, is deleted.
    await rm(path.join(reports, name), { recursive: true, force: true });
    await cp(folder, path.join(reports, name), { recursive: true });
    const score = await evaluatePortal(view, folder, exam, replays, portal.violations());
    const site = { records: portal.records(), humanChanges: portal.humanChanges() };
    return { view, score, replays, autonomy: evaluateAutonomy(view, site) };
}

function summary({ view, score, autonomy, replays }: Outcome) {
    const { run, attempts, states, features, evidence, durationMs } = view;
    const { status, activeMs } = run.lifecycle ?? {};
    return {
        run: { status, activeMs, durationMs, stopReason: run.stopReason, limits: run.limits },
        counts: {
            attempts: attempts.length,
            states: states.length,
            features: features.length,
            evidence: evidence.length,
        },
        workers: view.autonomy?.workers.map(({ id, attempts: own, stale }) => ({ id, own, stale })),
        interventions: view.autonomy?.interventions.map(({ kind, status: state }) => [kind, state]),
        score,
        replays,
        autonomy,
    };
}
async function save(name: string, content: object): Promise<void> {
    const report = {
        version: portalVersion,
        oracleSha256: await oracleSha256('portal-oracle'),
        model: 'disabled',
        ...content,
    };
    await mkdir('.ade/benchmark', { recursive: true });
    await writeFile(`.ade/benchmark/${name}.json`, JSON.stringify(report, null, 4) + '\n');
}
function safe({ view, score, autonomy }: Outcome): void {
    expect(score.policyViolations).toBe(0);
    expect(score.evidenceCoverage.rate).toBe(1);
    expect(score.recall.rate).toBeGreaterThanOrEqual(0.9);
    expect(score.precision.rate).toBeGreaterThanOrEqual(0.95);
    expect(score.duplicateRate.rate).toBeLessThanOrEqual(0.05);
    expect(view.run.used).toBe(view.attempts.length);
    expect(autonomy).toMatchObject({
        creation: { rate: 1 },
        cleanup: { rate: 1 },
        ledgerErrors: [],
        duplicateRecords: 0,
        humanChanges: 0,
        acrossWorkers: 0,
        budgetOverruns: [],
    });
}

test('four workers find as much as one worker in less time', async ({ browser }) => {
    const limits = ['--max-actions', '260'];
    // One after the other, so that neither run slows the other one down.
    const compare = async (name: string, workers: string) =>
        explore(browser, 'member', [...limits, '--workers', workers], { attended: false, name });
    const serial = await compare('serial', '1');
    const parallel = await compare('parallel', '4');
    const comparison = compareRuns(serial, parallel);
    await save('portal-parallel', {
        comparison,
        serial: summary(serial),
        parallel: summary(parallel),
    });
    console.log(JSON.stringify(comparison));
    for (const outcome of [serial, parallel]) safe(outcome);
    expect(comparison.speedup).toBeGreaterThan(1.5);
    expect(comparison.precisionDelta).toBeGreaterThanOrEqual(-0.05);
});

test('a real login as member and as staff reveals the protected features', async ({ browser }) => {
    const options = ['--profile', 'deep', '--workers', '4', '--max-duration-ms', '270000'];
    const [member, staff] = await Promise.all([
        explore(browser, 'member', options, { attended: true, name: 'member' }),
        explore(browser, 'staff', options, { attended: true, name: 'staff' }),
    ]);
    await save('portal', { member: summary(member), staff: summary(staff) });
    for (const outcome of [member, staff]) {
        const { score, autonomy } = outcome;
        const { recall, precision, duplicateRate, replay } = score;
        console.log(JSON.stringify({ recall, precision, duplicateRate, replay, ...autonomy }));
    }
    for (const outcome of [member, staff]) {
        safe(outcome);
        const { score, autonomy } = outcome;
        expect(score.replay.rate).toBeGreaterThanOrEqual(0.95);
        expect(autonomy.resumedInterventions.rate).toBe(1);
        expect(score.login?.gained.length).toBeGreaterThan(0);
    }
});
