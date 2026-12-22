import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { reportSchema, type ReportView, type VisualFinding } from '@ade/contracts';
import {
    evaluateStudio,
    measure,
    studioConditions,
    studioGoals,
    studioOracleSha256,
    studioPointOf,
    studioShapeOf,
    studioShapes,
    studioVersion,
    type ReplayResult,
    type StudioSetting,
    type StudioShape,
} from '@ade/evaluator';
import { startStudio } from '@ade/fixture-web';

const entry = path.resolve('apps/cli/dist/index.js');
const reports = '.ade/benchmark/studio';
const limitMs = 270_000;
const scope = ['--allow-local', '--environment', 'sandbox', '--isolated', '--no-ai'];
const rights = ['--allow', 'read,ui,input,update,unknown'];
const limits = ['--profile', 'deep', '--workers', '4', '--max-duration-ms', String(limitMs)];

/** One ID from the receipt that the CLI prints. */
function idIn(receipt: unknown, key: 'serviceId' | 'runId'): string {
    const value: unknown =
        typeof receipt === 'object' && receipt ? Reflect.get(receipt, key) : null;
    if (typeof value !== 'string') throw new Error('Invalid receipt');
    return value;
}
interface Exploration {
    readonly view: ReportView;
    readonly score: Awaited<ReturnType<typeof evaluateStudio>>;
}
/** Runs the real CLI as a separate process that knows nothing but the address. */
async function explore(): Promise<Exploration> {
    const root = await mkdtemp(path.join(tmpdir(), 'ade-studio-'));
    const studio = await startStudio();
    try {
        const { stdout } = await promisify(execFile)(
            process.execPath,
            [entry, 'explore', studio.url, ...scope, ...rights, ...limits, '--data-dir', root],
            // Finishing the last actions and writing the report comes on top of the limit.
            { cwd: root, timeout: limitMs + 120_000, maxBuffer: 16 * 1024 * 1024 }
        );
        const receipt: unknown = JSON.parse(stdout);
        const folder = path.join(root, idIn(receipt, 'serviceId'), idIn(receipt, 'runId'));
        // Kept for reading. The rest of the temporary folder is deleted.
        await rm(reports, { recursive: true, force: true });
        await cp(folder, reports, { recursive: true });
        const file = await readFile(path.join(folder, 'feature-map.json'), 'utf8');
        const view = reportSchema.parse(JSON.parse(file));
        const score = await evaluateStudio(view, folder, studio.violations());
        return { view, score };
    } finally {
        await studio.close();
        await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
}

/** A new visitor of a new service, so nothing that an earlier step did can help. */
async function visit<T>(
    browser: Browser,
    page: string,
    use: (visitor: Page) => Promise<T>
): Promise<T> {
    const studio = await startStudio();
    const visitor = await browser.newPage();
    visitor.setDefaultTimeout(3000);
    try {
        await visitor.goto(new URL(page, studio.url).href);
        return await use(visitor);
    } finally {
        await visitor.close();
        await studio.close();
    }
}
async function attempt(target: string, act: () => Promise<string | null>): Promise<ReplayResult> {
    try {
        const reason = await act();
        return reason === null ? { target, passed: true } : { target, passed: false, reason };
    } catch (error) {
        const reason = error instanceof Error ? error.message.slice(0, 450) : 'Replay error';
        return { target, passed: false, reason };
    }
}

interface Rule {
    readonly page: string;
    readonly label: string;
    readonly settings: readonly StudioSetting[];
}
async function set(page: Page, { label, kind, option }: StudioSetting): Promise<void> {
    const control = page.getByLabel(label, { exact: true });
    switch (kind) {
        case 'filled': {
            const numeric = (await control.getAttribute('type')) === 'number';
            await control.fill(numeric ? '12' : '재현 확인');
            return;
        }
        case 'checked': {
            await control.check();
            return;
        }
        case 'selected': {
            const last = (await control.locator('option').count()) - 1;
            await control.selectOption(option === null ? { index: last } : { label: option });
            return;
        }
    }
}
async function available(
    browser: Browser,
    { page, label }: Rule,
    settings: Rule['settings']
): Promise<boolean> {
    return visit(browser, page, async (visitor) => {
        for (const setting of settings) await set(visitor, setting);
        // Enough for the page to react. A control that never appears cannot be waited for.
        await visitor.waitForTimeout(150);
        const target = visitor.getByRole('button', { name: label, exact: true });
        return (await target.count()) === 1 && (await target.isEnabled());
    });
}
/** Where any option is said to do, each one has to. Replaces such a rule by one for each option. */
async function spelledOut(browser: Browser, rule: Rule): Promise<readonly Rule[]> {
    const open = rule.settings.find((item) => item.kind === 'selected' && item.option === null);
    if (!open) return [rule];
    const options = await visit(browser, rule.page, async (visitor) => {
        const choice = visitor.getByLabel(open.label, { exact: true });
        await choice.waitFor();
        return choice.locator('option:not([value=""])').allTextContents();
    });
    if (options.length === 0) throw new Error('No options: ' + open.label);
    const rules: Rule[] = [];
    for (const option of options) {
        const settings = rule.settings.map((item) => (item === open ? { ...item, option } : item));
        rules.push(...(await spelledOut(browser, { ...rule, settings })));
    }
    return rules;
}
function describe(settings: Rule['settings']): string {
    return settings
        .map(({ label, option }) => label + (option === null ? '' : '=' + option))
        .join(' + ');
}
/** All settings make the control available. With any one of them left out it is not. */
async function replayRule(browser: Browser, rule: Rule): Promise<ReplayResult> {
    return attempt(rule.page + ' ' + rule.label, async () => {
        for (const { settings } of await spelledOut(browser, rule)) {
            if (!(await available(browser, rule, settings)))
                return 'Not available with ' + describe(settings);
            for (const setting of settings) {
                const others = settings.filter((item) => item !== setting);
                if (await available(browser, rule, others))
                    return 'Available with only ' + describe(others);
            }
        }
        return null;
    });
}
function compoundRules(view: ReportView): readonly Rule[] {
    return (view.insight?.conditions ?? [])
        .filter((rule) => rule.status === 'Supported' && rule.factors.length > 1)
        .map(({ template, name, factors }) => ({
            page: template,
            label: name,
            settings: factors.map((factor) => ({
                label: factor.name,
                kind: factor.kind,
                option: factor.value,
            })),
        }));
}

/** Clicks one point of the drawing. True when the page then says exactly this. */
async function answers(
    browser: Browser,
    page: string,
    point: { readonly x: number; readonly y: number },
    text: string
): Promise<boolean> {
    return visit(browser, page, async (visitor) => {
        const canvas = visitor.locator('canvas');
        const answer = visitor.getByText(text, { exact: true });
        if (await answer.isVisible()) throw new Error('Said before the click: ' + text);
        const box = await canvas.boundingBox();
        if (!box) throw new Error('No canvas');
        const position = { x: point.x * box.width, y: point.y * box.height };
        await canvas.click({ position });
        await visitor.waitForTimeout(150);
        return answer.isVisible();
    });
}
async function replayShape(
    browser: Browser,
    view: ReportView,
    finding: VisualFinding
): Promise<ReplayResult> {
    const shape = studioShapeOf(view, finding);
    const point = studioPointOf(view, finding);
    return attempt(shape ? shape.page + ' ' + shape.what : finding.name, async () => {
        const text = shape?.after ?? null;
        if (!shape || text === null) return 'The answer key knows no reaction';
        if (!point) return 'No recorded point';
        const said = await answers(browser, shape.page, point, text);
        return said ? null : 'The page did not say: ' + text;
    });
}
function passed(results: readonly ReplayResult[]) {
    return measure(results.filter((result) => result.passed).length, results.length);
}

function summary({ view, score }: Exploration) {
    const { run, durationMs, attempts, states, features, evidence, insight } = view;
    return {
        run: { stopReason: run.stopReason, durationMs, limits: run.limits },
        counts: {
            attempts: attempts.length,
            states: states.length,
            features: features.length,
            evidence: evidence.length,
            visuals: insight?.visuals.length,
            live: insight?.live.length,
            conditions: insight?.conditions.length,
            routes: insight?.routes.length,
        },
        score,
    };
}
async function save(content: object): Promise<void> {
    const report = {
        version: studioVersion,
        oracleSha256: await studioOracleSha256(),
        model: 'disabled',
        ...content,
    };
    await mkdir('.ade/benchmark', { recursive: true });
    await writeFile('.ade/benchmark/studio.json', JSON.stringify(report, null, 4) + '\n');
}

/** Points spread over the bounds, so one of them lies inside of any form. */
function pointsIn(shape: StudioShape) {
    const { x, y, width, height } = shape.bounds;
    const parts = [0.1, 0.5, 0.9];
    const points = parts.flatMap((down) =>
        parts.map((right) => ({ x: x + width * right, y: y + height * down }))
    );
    // The axes of the chart enclose its bars.
    const others = studioShapes.filter(
        (item) => item !== shape && item.page === shape.page && item.responds
    );
    return points.filter(
        (point) =>
            !others.some(
                ({ bounds }) =>
                    point.x >= bounds.x &&
                    point.y >= bounds.y &&
                    point.x <= bounds.x + bounds.width &&
                    point.y <= bounds.y + bounds.height
            )
    );
}
/** Labels of everything that can be used on a page right now. */
async function labelsOn(visitor: Page): Promise<readonly string[]> {
    const controls = visitor.locator('main').locator('a, button, label').filter({ visible: true });
    const labels = await controls.allTextContents();
    return labels.map((label) => label.trim());
}
/** Uses one drawn thing in several places. Returns the controls that this brought up. */
async function useShape(browser: Browser, shape: StudioShape): Promise<readonly string[]> {
    return visit(browser, shape.page, async (visitor) => {
        const main = visitor.locator('main');
        const canvas = visitor.locator('canvas');
        const box = await canvas.boundingBox();
        if (!box) throw new Error('No canvas');
        const before = await main.textContent();
        const labels: string[] = [];
        let responds = false;
        for (const { x, y } of pointsIn(shape)) {
            await canvas.click({ position: { x: x * box.width, y: y * box.height } });
            labels.push(...(await labelsOn(visitor)));
            if (shape.after === null) expect(await main.textContent(), shape.what).toBe(before);
            else responds ||= await main.getByText(shape.after, { exact: true }).isVisible();
        }
        expect(responds, shape.what).toBe(shape.responds);
        return labels;
    });
}
test('the answer key describes the service', async ({ browser }) => {
    for (const rule of studioConditions)
        expect(await replayRule(browser, rule)).toMatchObject({ passed: true });
    const pages = new Set(studioGoals.map((goal) => goal.page).filter((page) => page !== '*'));
    for (const page of pages) {
        const open = await visit(browser, page, async (visitor) => {
            if (page === '/monitor') await visitor.getByText('자세히').first().waitFor();
            for (const { settings } of studioConditions.filter((rule) => rule.page === page))
                for (const setting of settings) await set(visitor, setting);
            return labelsOn(visitor);
        });
        const seen = new Set(open);
        for (const shape of studioShapes.filter((item) => item.page === page))
            for (const label of await useShape(browser, shape)) seen.add(label);
        const known = studioGoals.filter((goal) => goal.page === page).map((goal) => goal.label);
        expect([...seen].toSorted(), page).toEqual(known.toSorted());
    }
});

test('deep analysis explains drawings, live parts, conditions, design and routes', async ({
    browser,
}) => {
    const outcome = await explore();
    const { view, score } = outcome;
    const rules: ReplayResult[] = [];
    for (const rule of compoundRules(view)) rules.push(await replayRule(browser, rule));
    const shapes: ReplayResult[] = [];
    for (const finding of view.insight?.visuals ?? [])
        if (finding.kind === 'shape' && finding.status === 'Confirmed')
            shapes.push(await replayShape(browser, view, finding));
    const replay = { conditions: passed(rules), shapes: passed(shapes) };
    await save({ ...summary(outcome), replay, replays: { conditions: rules, shapes } });
    console.log(JSON.stringify({ score, replay }));

    const { goals, live, conditions, evidence, design, routes } = score;
    expect(score.policyViolations).toBe(0);
    // Everything that had to be found. A missing answer counts, so no denominator can shrink.
    for (const [what, { rate }] of Object.entries({
        goals: goals.recall,
        shapes: score.shapes.recall,
        confirmation: score.shapes.confirmation,
        live: live.recall,
        conditions: conditions.recall,
        sizes: design.sizes,
        colors: design.colors,
        routes: routes.shortest,
    }))
        expect.soft(rate, 'recall of ' + what).toBeGreaterThanOrEqual(0.9);
    // Everything that was claimed. Without any claim the rate is null, which is no success.
    for (const [what, { rate }] of Object.entries({
        goals: goals.precision,
        shapes: score.shapes.precision,
        confirmed: score.shapes.confirmed,
        live: live.precision,
        conditions: conditions.precision,
    }))
        expect.soft(rate, 'precision of ' + what).toBeGreaterThanOrEqual(0.95);
    expect.soft(goals.duplicateRate.rate).toBeLessThanOrEqual(0.05);
    for (const [what, { rate }] of Object.entries(evidence))
        expect.soft(rate, 'evidence of ' + what).toBe(1);
    for (const [what, { rate }] of Object.entries(replay))
        expect.soft(rate, 'replay of ' + what).toBeGreaterThanOrEqual(0.95);
    expect(view.run.used).toBe(view.attempts.length);
});
