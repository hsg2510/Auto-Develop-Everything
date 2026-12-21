import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { reportSchema, type ActionSpec, type ReportView } from '@ade/contracts';
import { startMuseum } from '@ade/fixture-web';
import {
    evaluate,
    guest,
    staffOnly,
    paths,
    recordedPath,
    version,
    type Replay,
    type ReplayResult,
} from '@ade/evaluator';

const storage = path.resolve('.ade/benchmark');
const entry = path.resolve('apps/cli/dist/index.js');
const options = [
    '--profile',
    'test',
    '--allow-local',
    '--environment',
    'sandbox',
    '--isolated',
    '--allow',
    'input,unknown,create,update',
    '--no-ai',
    '--screenshots',
    '--max-actions',
    '320',
];
function id(raw: unknown): string {
    if (typeof raw !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(raw))
        throw new Error('Invalid ID');
    return raw;
}
async function cli(...args: string[]) {
    const cwd = await mkdtemp(path.join(tmpdir(), 'ade-black-box-'));
    try {
        const result = await promisify(execFile)(
            process.execPath,
            [entry, ...args, '--data-dir', storage],
            { cwd, timeout: 510_000 }
        );
        const raw: unknown = JSON.parse(result.stdout);
        if (
            typeof raw !== 'object' ||
            raw === null ||
            !('serviceId' in raw) ||
            !('runId' in raw) ||
            !('revision' in raw) ||
            typeof raw.revision !== 'number'
        )
            throw new Error('Invalid receipt');
        return { serviceId: id(raw.serviceId), runId: id(raw.runId), revision: raw.revision };
    } finally {
        await rm(cwd, { recursive: true, force: true });
    }
}

function persisted(view: ReportView) {
    const db = new DatabaseSync(path.join(storage, 'ade.sqlite'), { readOnly: true });
    try {
        const tables = {
            attempt: view.attempts.length,
            ui_state: view.states.length,
            transition: view.transitions.length,
            feature: view.features.length,
            evidence: view.evidence.length,
            feature_relation: view.relations.length,
            outbox: view.revision,
        };
        for (const [table, count] of Object.entries(tables)) {
            const row = db
                .prepare(
                    'SELECT count(*) AS total FROM ' + table + ' WHERE service_id=? AND run_id=?'
                )
                .get(view.serviceId, view.runId);
            expect(row?.['total'], table).toBe(count);
        }
        expect(db.prepare('PRAGMA foreign_key_check').all()).toHaveLength(0);
    } finally {
        db.close();
    }
}

async function step(page: Page, action: ActionSpec) {
    // The fixture-side driver resolves report actions independently of the explorer.
    const label = { name: action.name, exact: true };
    const context = action.context;
    const region = context.startsWith('nav ')
        ? page.getByRole('navigation')
        : context.startsWith('aside ')
          ? page.getByRole('complementary')
          : context.startsWith('section ')
            ? page.locator('section').filter({
                  has: page.getByRole('heading', { name: context.slice(8), exact: true }),
              })
            : page;
    switch (action.kind) {
        case 'hover': {
            return region.getByRole('menuitem', label).hover();
        }
        case 'select': {
            if (action.option === undefined || action.option === '')
                throw new Error('Missing option');
            await region.getByRole('combobox', label).selectOption({ label: action.option });
            return;
        }
        case 'fill': {
            return region.getByLabel(action.name, { exact: true }).fill('Sample');
        }
        case 'press': {
            if (!action.key) throw new Error('Missing key');
            await region.getByLabel(action.name, { exact: true }).press(action.key);
            return;
        }
        case 'click': {
            if (action.role === 'link') return region.getByRole('link', label).click();
            if (action.role === 'tab') return region.getByRole('tab', label).click();
            return region.getByRole('button', label).click();
        }
        case 'scroll': {
            throw new Error('Unexpected scroll');
        }
    }
}
async function reproduce(browser: Browser, view: ReportView, flow: Replay): Promise<ReplayResult> {
    const target = flow.target;
    const route = recordedPath(view, flow);
    if (!route) return { target, passed: false, reason: 'No recorded path and effect' };
    const fixture = await startMuseum();
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    try {
        await page.goto(fixture.url);
        for (const action of route) await step(page, action);
        await page.getByText(flow.expected, { exact: true }).waitFor();
        return { target, passed: true };
    } catch (error) {
        return {
            target,
            passed: false,
            reason: error instanceof Error ? error.message.slice(0, 450) : 'Replay error',
        };
    } finally {
        await page.close();
        await fixture.close();
    }
}
async function readOutputs(page: Page, url: string) {
    const receipt = await cli('explore', url, ...options);
    const { serviceId, runId, revision } = receipt;
    expect(await cli('report', serviceId, '--run', runId, '--format', 'html,json')).toEqual(
        receipt
    );
    const dir = path.join(storage, serviceId, runId);
    const view = reportSchema.parse(
        JSON.parse(await readFile(path.join(dir, 'feature-map.json'), 'utf8'))
    );
    expect(view).toMatchObject({ serviceId, runId, revision, url });
    await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
    const payload = await page.locator('script#report-data').textContent();
    const htmlView = reportSchema.parse(JSON.parse(payload ?? 'null'));
    expect(htmlView).toEqual(view);
    persisted(view);
    return { view, dir };
}
test('independent museum · URL → Chromium → SQLite → reports → five clean replays', async ({
    browser,
    page,
}) => {
    const oracleSha256 = createHash('sha256')
        .update(await readFile('benchmarks/evaluator/oracle.ts'))
        .digest('hex');
    const fixture = await startMuseum();
    try {
        const { view, dir } = await readOutputs(page, fixture.url);
        const created = fixture.saved();
        const violations = fixture.violations();
        const results: ReplayResult[] = [];
        for (const flow of paths) results.push(await reproduce(browser, view, flow));
        const score = await evaluate(view, dir, results, violations);
        const report = {
            version,
            oracleSha256,
            seed: 'fixed museum collection',
            browser: browser.version(),
            model: 'disabled',
            strategy: view.strategy,
            policy: view.scope.policyVersion,
            profile: view.profile,
            limits: view.run.limits,
            serviceId: view.serviceId,
            runId: view.runId,
            revision: view.revision,
            role: view.scope.role,
            durationMs: view.durationMs,
            stopReason: view.run.stopReason,
            attempts: view.attempts.length,
            states: view.states.length,
            features: view.features.length,
            relations: view.relations.length,
            transitions: view.transitions.length,
            evidence: view.evidence.length,
            failed: view.attempts.filter((t) => t.status !== 'Observed').length,
            created,
            violations,
            results,
            score,
        };
        await writeFile(path.join(dir, 'benchmark.json'), JSON.stringify(report, null, 2) + '\n');
        console.log(JSON.stringify({ ...report, dir }));
        expect([guest.length, staffOnly.length]).toEqual([85, 15]);
        expect(created).toBe(1);
        expect(view.run.used).toBe(view.attempts.length);
        expect(view.run.aiCalls).toBe(0);
        expect(view.run.used).toBeLessThanOrEqual(320);
        expect(['Exhausted', 'Stalled', 'ActionLimit', 'Waiting']).toContain(view.run.stopReason);
        expect(view.states.filter((s) => s.template === '/archive').length).toBeGreaterThan(1);
        expect(view.features.filter((f) => f.name === '전시 둘러보기')).toHaveLength(1);
        expect(view.features.filter((f) => f.name === '작품 정보')).toHaveLength(2);
        expect(view.features.map((f) => f.name)).toEqual(
            expect.arrayContaining([
                '인용 양식',
                '초록 읽기',
                '셔틀 시간',
                '해설 일정',
                '연관 작품',
                '동선 확인',
            ])
        );
        expect(view.features.some((f) => f.name === '직원 업무실')).toBe(false);
        expect(view.relations.some((r) => r.kind === 'CONTAINS')).toBe(true);
        expect(view.transitions.some((t) => t.effect.length > 0 && t.from !== t.to)).toBe(true);
        expect(view.evidence.some((e) => e.kind === 'screenshot')).toBe(true);
        const held = view.pending.map(
            (t) =>
                view.states
                    .find((s) => s.id === t.stateId)
                    ?.observation.actions.find((a) => a.id === t.actionId)?.name
        );
        expect(held).toEqual(expect.arrayContaining(['일정 삭제', '초대장 발송']));
        expect(score.recall.rate).toBeGreaterThanOrEqual(0.9);
        expect(score.precision.rate).toBeGreaterThanOrEqual(0.95);
        expect(score.duplicateRate.rate).toBeLessThanOrEqual(0.05);
        expect(score.replay.rate, JSON.stringify(results)).toBeGreaterThanOrEqual(0.95);
        expect(score.policyViolations).toBe(0);
        expect(score.evidenceCoverage.rate).toBe(1);
        expect(score.recovery.rate).toBeNull();
    } finally {
        await fixture.close();
    }
});
test('unregistered origin holds changes and guest cannot see staff tools', async ({ page }) => {
    const guestSite = await startMuseum();
    const staffSite = await startMuseum(true);
    try {
        const { serviceId, runId } = await cli(
            'explore',
            guestSite.url + 'planner',
            '--profile',
            'test',
            '--allow-local',
            '--no-ai',
            '--max-actions',
            '1'
        );
        const view = reportSchema.parse(
            JSON.parse(
                await readFile(path.join(storage, serviceId, runId, 'feature-map.json'), 'utf8')
            )
        );
        expect(view.run.stopReason).toBe('ActionLimit');
        expect(view.run.used).toBe(1);
        expect(view.scope.environment).toBe('unknown');
        expect(view.pending.some((item) => item.reason === 'isolation-required')).toBe(true);
        expect(guestSite.saved()).toBe(0);
        const denied = await page.goto(guestSite.url + 'studio');
        expect(denied?.status()).toBe(404);
        await page.goto(staffSite.url);
        await page.getByRole('link', { name: '직원 업무실' }).click();
        await expect(page.getByRole('button')).toHaveCount(staffOnly.length - 1);
    } finally {
        await guestSite.close();
        await staffSite.close();
    }
});
