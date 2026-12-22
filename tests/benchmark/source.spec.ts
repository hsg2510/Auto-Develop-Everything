import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import {
    expect,
    test,
    type Browser,
    type Locator,
    type Page,
    type Request,
} from '@playwright/test';
import { reportSchema, type Need, type ReportView } from '@ade/contracts';
import {
    deployedSettings,
    evaluateSource,
    findTexts,
    readSourceProject,
    scoreSourceConditions,
    sourceChanged,
    sourceControls,
    sourceDisputes,
    sourceEndpoints,
    sourceEntities,
    sourceName,
    sourceOracleSha256,
    sourceRoutes,
    sourceTests,
    sourceVersion,
    type SourceControl,
    type SourceEndpoint,
    type SourceMatch,
    type SourceScore,
} from '@ade/evaluator';
import { startWorkshop, type Workshop, type WorkshopOptions } from '@ade/fixture-source';

const entry = path.resolve('apps/cli/dist/index.js');
const reports = '.ade/benchmark/source';
const results = '.ade/benchmark/source.json';
const limitMs = 200_000;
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
interface Exploration<T> {
    readonly view: ReportView;
    readonly result: T;
    /** Files of the whole data folder that give away a secret or the path of the project. */
    readonly leaks: readonly string[];
    readonly violations: readonly string[];
}
/** Runs the real CLI as a separate process that knows the address and, if given, the project. */
async function explore<T>(
    name: string,
    options: (workshop: Workshop) => readonly string[],
    judge: (view: ReportView, folder: string, workshop: Workshop) => T | Promise<T>
): Promise<Exploration<T>> {
    const root = await mkdtemp(path.join(tmpdir(), 'ade-source-'));
    const workshop = await startWorkshop();
    try {
        const { stdout, stderr } = await promisify(execFile)(
            process.execPath,
            [
                entry,
                'explore',
                workshop.url,
                ...scope,
                ...rights,
                ...limits,
                ...options(workshop),
                '--data-dir',
                root,
            ],
            // Finishing the last actions and writing the report comes on top of the limit.
            { cwd: root, timeout: limitMs + 120_000, maxBuffer: 16 * 1024 * 1024 }
        );
        const receipt: unknown = JSON.parse(stdout);
        const folder = path.join(root, idIn(receipt, 'serviceId'), idIn(receipt, 'runId'));
        const said = workshop.secrets.some((secret) => (stdout + stderr).includes(secret));
        const leaks = await findTexts(root, [...workshop.secrets, workshop.folder]);
        // Kept for reading. The rest of the temporary folder is deleted.
        await rm(path.join(reports, name), { recursive: true, force: true });
        await cp(folder, path.join(reports, name), { recursive: true });
        const file = await readFile(path.join(folder, 'feature-map.json'), 'utf8');
        const view = reportSchema.parse(JSON.parse(file));
        return {
            view,
            result: await judge(view, folder, workshop),
            leaks: [...leaks, ...(said ? ['output of the CLI'] : [])],
            violations: workshop.violations(),
        };
    } finally {
        await workshop.close();
        await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
}
function summary({ view, leaks, violations }: Exploration<unknown>) {
    const { run, durationMs, attempts, states, features, evidence, insight, source } = view;
    return {
        measuredAt: new Date().toISOString(),
        run: { stopReason: run.stopReason, durationMs, limits: run.limits },
        counts: {
            attempts: attempts.length,
            states: states.length,
            features: features.length,
            evidence: evidence.length,
            conditions: insight?.conditions.length,
            facts: source?.catalog.facts.length,
            links: source?.links.length,
        },
        leaks,
        violations,
    };
}
/** Both explorations share one file. Each of them replaces only its own part. */
async function save(part: 'withSource' | 'browserOnly', content: object): Promise<void> {
    const text = await readFile(results, 'utf8').catch(() => '{}');
    const before: unknown = JSON.parse(text);
    const report = {
        ...(typeof before === 'object' ? before : {}),
        version: sourceVersion,
        oracleSha256: await sourceOracleSha256(),
        model: 'disabled',
        [part]: content,
    };
    await mkdir(path.dirname(results), { recursive: true });
    await writeFile(results, JSON.stringify(report, null, 4) + '\n');
}

/** Who looks at the service. The rights are those of the project. */
interface Visitor {
    readonly options: WorkshopOptions;
    readonly permissions: readonly string[];
}
const everything = ['laser-cutting'];
const visitors = {
    member: { options: { version: 'checkout', visitor: 'member' }, permissions: [] },
    staff: { options: { version: 'checkout', visitor: 'staff' }, permissions: ['loans:extend'] },
    owner: {
        options: { version: 'checkout', visitor: 'owner', flags: everything },
        permissions: ['loans:extend', 'stock:discard'],
    },
} as const satisfies Record<string, Visitor>;
function mayUse({ options, permissions }: Visitor, needs: readonly Need[]): boolean {
    return needs.every(({ kind, name }) => {
        const names = name.split(' | ');
        if (kind === 'role') return names.includes(options.visitor ?? '');
        if (kind === 'permission') return names.some((item) => permissions.includes(item));
        return kind !== 'flag' || options.flags?.includes(name) === true;
    });
}
function routeNeeds(page: string): readonly Need[] {
    return sourceRoutes.find((route) => route.path === page)?.needs ?? [];
}

/** Requests of each page that have no answer yet. */
const waiting = new WeakMap<Page, Set<Request>>();
function follow(page: Page): void {
    const open = new Set<Request>();
    waiting.set(page, open);
    page.on('request', (request) => open.add(request));
    const settle = (request: Request) => open.delete(request);
    page.on('requestfinished', settle);
    page.on('requestfailed', settle);
}
/** An answer can lead to the next request. Without any for a while, the page has settled. */
async function settled(page: Page): Promise<void> {
    for (let quiet = 0; quiet < 3; quiet += 1) {
        await page.waitForTimeout(20);
        if ((waiting.get(page)?.size ?? 0) > 0) quiet = -1;
    }
}
/** A page of a service that nobody has changed yet, apart from things of the visitor. */
async function visit(
    browser: Browser,
    options: WorkshopOptions,
    use: (page: Page, workshop: Workshop) => Promise<void>
): Promise<void> {
    const workshop = await startWorkshop(options);
    const page = await browser.newPage({ baseURL: workshop.url });
    page.setDefaultTimeout(3000);
    follow(page);
    try {
        // Lists of what is lent and repaired only show things of the visitor.
        if (options.visitor !== 'member' && options.visitor !== undefined) {
            await page.request.post('api/loans', { data: { toolId: 4, days: 3 } });
            await page.request.post('api/repairs', { data: { item: '걸상', kind: 'chair' } });
        }
        await use(page, workshop);
    } finally {
        await page.close();
        await workshop.close();
    }
}
/** One tool can be borrowed and the other one is out, so both have controls of their own. */
function addressesOf(page: string): readonly string[] {
    if (page === '*') return ['/'];
    return page.includes(':id') ? ['/tools/1', '/tools/2'] : [page];
}
async function open(page: Page, address: string): Promise<void> {
    await page.goto(address);
    await settled(page);
}
function find(page: Page, { page: where, label, within }: SourceControl): Locator {
    const area = page.locator(where === '*' ? 'header' : 'main');
    const part = within === undefined ? area : area.getByRole('region', { name: within });
    const [first, ...rest] = (
        ['button', 'link', 'tab', 'checkbox', 'combobox', 'textbox', 'spinbutton'] as const
    ).map((role) => part.getByRole(role, { name: label, exact: true }));
    if (!first) throw new Error('No role');
    let found = first;
    for (const other of rest) found = found.or(other);
    return found.first();
}
function settingOf(item: SourceControl, label: string): SourceControl {
    return { page: item.page, label, spots: [] };
}
/** Enters a value, or takes it back. */
async function set(control: Locator, value: string | null, on = true): Promise<void> {
    const options = await control.locator('option').allTextContents();
    if (options.length > 0)
        await control.selectOption({ label: on ? (value ?? '') : '선택하세요' });
    else if ((await control.getAttribute('type')) === 'checkbox') await control.setChecked(on);
    else if ((await control.getAttribute('type')) === 'number') await control.fill(on ? '40' : '');
    else await control.fill(on ? '재현 확인' : '');
}
async function optionsOf(control: Locator): Promise<readonly string[]> {
    const options = await control.locator('option').allTextContents();
    return options.filter((option) => option !== '선택하세요');
}
/** Uses the other controls that this one needs and enters a value for each setting. */
async function prepare(page: Page, item: SourceControl, settings: readonly Need[]): Promise<void> {
    for (const { kind, name } of item.shown ?? [])
        if (kind === 'control') await find(page, settingOf(item, name)).click();
    for (const { name, value } of settings) {
        const control = find(page, settingOf(item, name));
        const [first = null] = await optionsOf(control);
        await set(control, value ?? first);
    }
}
async function openWith(page: Page, item: SourceControl, settings: readonly Need[]) {
    for (const address of addressesOf(item.page)) {
        await open(page, address);
        await prepare(page, item, settings).catch(() => null);
        const control = find(page, item);
        if (await control.isVisible()) return control;
    }
    return null;
}
const settingsOf = (item: SourceControl) =>
    [...(item.shown ?? []), ...(item.enabled ?? [])].filter(({ kind }) => kind === 'setting');

/** Names of everything that can be used on a page right now, and where its links lead. */
async function namesOn(page: Page, area: string) {
    const visible = (selector: string) =>
        page.locator(area).locator(selector).filter({ visible: true });
    const names = await visible('a, button, .field > span, .check').allTextContents();
    const links = await visible('a').evaluateAll((all) =>
        all.map((link) => link.getAttribute('href') ?? '')
    );
    return { names: names.map((name) => name.trim()), links };
}
/** Names on one page of the key, before and after everything that brings up more of them. */
async function explorePage(page: Page, where: string, settings: Settings) {
    const names = new Set<string>();
    const links = new Set<string>();
    const look = async () => {
        const seen = await namesOn(page, where === '*' ? 'header' : 'main');
        for (const name of seen.names) names.add(name);
        for (const link of seen.links) links.add(link.replace(/\/\d+/u, '/:id'));
    };
    for (const address of addressesOf(where)) {
        await open(page, address);
        await look();
        for (const item of sourceControls.filter((other) => isOn(other, where))) {
            if (item.shown === undefined) continue;
            await open(page, address);
            await prepare(page, item, settings(item)).catch(() => null);
            await look();
        }
    }
    return { names, links };
}
function isOn({ page, also = [] }: SourceControl, where: string): boolean {
    return page === where || also.includes(where);
}
type Settings = (item: SourceControl) => readonly Need[];

/** Available with all settings and, as soon as one of them is missing or another option, not. */
async function checkSettings(page: Page, item: SourceControl, settings: readonly Need[]) {
    const available = async () => {
        const control = find(page, item);
        return (await control.isVisible()) && (await control.isEnabled());
    };
    const name = sourceName(item);
    await openWith(page, item, settings);
    expect(await available(), name).toBe(true);
    for (const { name: label, value } of settings) {
        const control = find(page, settingOf(item, label));
        const options = await optionsOf(control);
        const chosen = value ?? options[0] ?? null;
        for (const option of options) {
            await set(control, option);
            expect(await available(), name).toBe(value === null || option === value);
        }
        await set(control, null, false);
        expect(await available(), name).toBe(false);
        await set(control, chosen);
        expect(await available(), name).toBe(true);
    }
}
async function limitsOf(control: Locator): Promise<readonly string[]> {
    const found: string[] = [];
    for (const name of ['maxlength', 'min', 'max']) {
        const value = await control.getAttribute(name);
        if (value !== null) found.push(name + '=' + value);
    }
    return found;
}
/** Requests of a click, apart from what a page loads by itself. */
async function callsOf(page: Page, control: Locator): Promise<readonly string[]> {
    const calls = new Set<string>();
    const loads = new Set(sourceRoutes.flatMap((route) => route.loads));
    const listen = (request: { method: () => string; url: () => string }) => {
        const { pathname } = new URL(request.url());
        const name = request.method() + ' ' + pathname.replaceAll(/\/\d+(?=\/|$)/gu, '/:id');
        if (pathname.startsWith('/api/') && !loads.has(name)) calls.add(name);
    };
    page.on('request', listen);
    await control.click();
    await settled(page);
    page.off('request', listen);
    return [...calls];
}

/** Valid for every endpoint. Each one takes what it needs. */
const valid = {
    toolId: 1,
    days: 3,
    slot: 'morning',
    item: '걸상',
    kind: 'chair',
    symptom: '',
    name: '새 사포',
    amount: 3,
    title: '이름표',
    change: 'book',
    way: 'app',
} as const;
/** A number, or a text of this length. */
function valueOf(field: string, size: number): string | number {
    const usual: unknown = Reflect.get(valid, field);
    return typeof usual === 'number' ? size : 'x'.repeat(size);
}
let asked = 0;
async function ask(page: Page, name: string, change: object): Promise<number> {
    const [method = '', address = ''] = name.split(' ');
    const url = address.replace(':id', '1');
    if (method === 'GET') {
        const answer = await page.request.get(url + '?wood=oak&width=40&bench=wood&slot=morning');
        return answer.status();
    }
    asked += 1;
    // Names in the stock are unique.
    const data = { ...valid, name: '새 사포 ' + String(asked), ...change };
    const answer = await page.request.fetch(url, { method, data });
    return answer.status();
}

/** Each limit is the last value that is accepted. */
async function checkRules(page: Page, { name, rules }: SourceEndpoint): Promise<void> {
    for (const [field, numbers] of Object.entries(rules))
        for (const [index, number] of numbers.entries()) {
            const beyond = index === numbers.length - 1 ? number + 1 : number - 1;
            const what = name + ' ' + field;
            const fits = await ask(page, name, { [field]: valueOf(field, number) });
            expect([200, 201, 204, 409], what).toContain(fits);
            const status = await ask(page, name, { [field]: valueOf(field, beyond) });
            expect(status, what).toBe(400);
        }
}

test.describe('the answer key', () => {
    test('describes what every visitor can see', async ({ browser }) => {
        const cases: readonly (Visitor & { readonly settings: Settings })[] = [
            ...Object.values(visitors).map((visitor) => ({ ...visitor, settings: settingsOf })),
            { options: {}, permissions: [], settings: deployedSettings },
        ];
        for (const { settings, ...visitor } of cases) {
            const deployed = visitor.options.version === undefined;
            await visit(browser, visitor.options, async (page) => {
                const links = new Set<string>();
                for (const where of ['*', ...sourceRoutes.map((route) => route.path)]) {
                    if (!mayUse(visitor, routeNeeds(where)) || (deployed && where === '/board'))
                        continue;
                    const known = sourceControls.filter((item) => {
                        if (!isOn(item, where)) return false;
                        if (deployed) return item.candidate === undefined;
                        return item.spots.length > 0 && mayUse(visitor, item.shown ?? []);
                    });
                    const seen = await explorePage(page, where, settings);
                    for (const link of seen.links) links.add(link);
                    const labels = new Set(known.map(({ label }) => label));
                    expect([...seen.names].toSorted(), where).toEqual([...labels].toSorted());
                }
                const open = sourceRoutes.filter(
                    ({ linked, needs }) => linked && mayUse(visitor, needs)
                );
                const paths = open.map((route) => route.path).toSorted();
                expect([...links].toSorted()).toEqual(paths);
            });
        }
    });

    test('describes settings, limits and requests', async ({ browser }) => {
        await visit(browser, {}, async (page) => {
            for (const item of sourceControls.filter(({ candidate }) => candidate === undefined))
                if (deployedSettings(item).length > 0)
                    await checkSettings(page, item, deployedSettings(item));
        });
        await visit(browser, visitors.owner.options, async (page) => {
            for (const item of sourceControls.filter(({ spots }) => spots.length > 0)) {
                const settings = settingsOf(item);
                if (settings.length > 0) await checkSettings(page, item, settings);
                const control = await openWith(page, item, settings);
                if (!control) throw new Error('Not found: ' + sourceName(item));
                expect(await limitsOf(control), sourceName(item)).toEqual(item.limits ?? []);
                const role = await control.evaluate((node) => node.tagName);
                if (role !== 'BUTTON' && role !== 'A') continue;
                expect(await callsOf(page, control), sourceName(item)).toEqual(item.calls ?? []);
            }
        });
    });

    test('names the differences between the code and the service', async ({ browser }) => {
        const facts = async (options: WorkshopOptions) => {
            const found: string[] = [];
            await visit(browser, options, async (page) => {
                for (const { page: where, label } of sourceDisputes) {
                    const item = { page: where, label, spots: [] };
                    const control = await openWith(page, item, []);
                    const target = await control?.getAttribute('href');
                    const limits = control ? await limitsOf(control) : ['absent'];
                    found.push([target ?? '', ...limits].join(' '));
                }
            });
            return found;
        };
        const observed = await facts({});
        const code = await facts(visitors.member.options);
        for (const [index, dispute] of sourceDisputes.entries()) {
            const [here = '', there = ''] = [observed[index], code[index]];
            if (dispute.kind === 'condition') continue;
            expect(here, dispute.label).not.toBe(there);
            if (dispute.kind === 'access') continue;
            expect(here, dispute.label).toMatch(dispute.observed);
            expect(there, dispute.label).toMatch(dispute.source);
        }
    });

    test('describes the endpoints', async ({ browser }) => {
        for (const visitor of [visitors.member, visitors.staff, visitors.owner])
            await visit(browser, visitor.options, async (page) => {
                for (const endpoint of sourceEndpoints) {
                    const status = await ask(page, endpoint.name, {});
                    const allowed = mayUse(visitor, endpoint.needs);
                    expect(status === 403 || status === 404, endpoint.name).toBe(!allowed);
                    if (!allowed) continue;
                    expect(status, endpoint.name).toBeLessThan(400);
                    await checkRules(page, endpoint);
                }
            });
    });

    test('describes the files of the project', async () => {
        const workshop = await startWorkshop();
        try {
            await readSourceProject(workshop.project);
            expect(sourceChanged.toSorted()).toEqual(workshop.changed);
            const read = (file: string) => readFile(path.join(workshop.project, file), 'utf8');
            const db = new DatabaseSync(':memory:');
            db.exec(await read('db/schema.sql'));
            const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
            const names = sourceEntities.map(({ name }) => name);
            expect(tables.map((table) => table['name']).toSorted()).toEqual(names.toSorted());
            for (const { name, fields } of sourceEntities) {
                const columns = db.prepare(`PRAGMA table_info(${name})`).all();
                const refers = db.prepare(`PRAGMA foreign_key_list(${name})`).all();
                const indexes = db
                    .prepare(
                        `SELECT i.name FROM pragma_index_list('${name}') l, pragma_index_info(l.name) i
                         WHERE l."unique" GROUP BY l.name HAVING count(*) = 1`
                    )
                    .all();
                const unique = new Set(indexes.map((index) => index['name']));
                const found = columns.map((column) => {
                    const own = column['pk'] === 1 && name !== 'tool_waits';
                    const preset = column['dflt_value'] !== null;
                    return {
                        name: column['name'],
                        type: String(column['type']).toLowerCase(),
                        required: own || preset ? null : column['notnull'] === 1,
                        unique: own ? null : unique.has(column['name'] ?? null),
                        refers:
                            refers.find((item) => item['from'] === column['name'])?.['table'] ??
                            null,
                    };
                });
                expect(found, name).toEqual(fields);
            }
            db.close();
            for (const { file, title, status, names: used, page, opens } of sourceTests) {
                const text = await read(file);
                expect(text.includes(`.skip('${title}'`), title).toBe(status === 'skipped');
                for (const name of used) expect(text, title).toContain(`'${name}'`);
                expect(opens && !text.includes(`goto('${page}')`), title).toBe(false);
            }
        } finally {
            await workshop.close();
        }
    });
});

/** Names what failed. What would have been right stays in the key. */
function failures({ missed, wrong }: SourceMatch): string {
    return `missed: ${missed.join(', ') || 'none'}; wrong: ${wrong.join(', ') || 'none'}`;
}
function isMatch(value: object): value is SourceMatch {
    return 'recall' in value && 'precision' in value;
}
function matchesOf(score: SourceScore): readonly (readonly [string, SourceMatch])[] {
    return Object.entries<object>({ ...score }).flatMap(([name, value]) =>
        isMatch(value) ? [[name, value] as const] : []
    );
}
test('static analysis explains what the browser saw', async () => {
    const outcome = await explore(
        'with-source',
        ({ project, build }) => ['--source', project, '--source-build', build],
        (view, folder, workshop) =>
            evaluateSource(
                view,
                folder,
                {
                    folder: workshop.project,
                    build: workshop.build,
                    revision: workshop.revision,
                    commits: workshop.commits,
                    secrets: workshop.secrets,
                    privateName: workshop.folder,
                },
                workshop.violations()
            )
    );
    const { view, result: score, leaks } = outcome;
    const conditions = scoreSourceConditions(view);
    await save('withSource', { ...summary(outcome), score, conditions });
    const rates = matchesOf(score).map(
        ([name, { recall, precision }]) => [name, { recall, precision }] as const
    );
    const { evidence, related, safety } = score;
    console.log(JSON.stringify({ ...Object.fromEntries(rates), evidence, related, safety }));

    // Everything that had to be found. A missing answer counts, so no denominator can shrink.
    // Everything that was claimed. Without any claim the rate is null, which is no success.
    for (const [name, value] of matchesOf(score)) {
        const text = failures(value);
        expect.soft(value.recall.rate, `recall of ${name}; ${text}`).toBeGreaterThanOrEqual(0.9);
        expect
            .soft(value.precision.rate, `precision of ${name}; ${text}`)
            .toBeGreaterThanOrEqual(0.95);
    }
    // These links are optional. Those that exist have to be right.
    expect
        .soft(related.rate ?? 1, 'other links; wrong: ' + score.relatedWrong.join(', '))
        .toBeGreaterThanOrEqual(0.95);
    expect.soft(evidence.rate, 'evidence; ' + score.evidenceWrong.join(', ')).toBe(1);
    const { details, ...counters } = safety;
    expect
        .soft(counters, details.join(', '))
        .toEqual({ secrets: 0, paths: 0, forbiddenFacts: 0, violations: 0 });
    expect.soft(leaks).toEqual([]);
    expect(view.run.used).toBe(view.attempts.length);
});

test('without a project the browser explores on its own', async () => {
    const outcome = await explore('browser-only', () => [], scoreSourceConditions);
    const { view, result: conditions, violations } = outcome;
    await save('browserOnly', { ...summary(outcome), conditions });
    console.log(JSON.stringify({ conditions }));
    // Recorded for comparison. How many it finds by itself is no part of this phase.
    expect(conditions.recall.total).toBeGreaterThan(0);
    expect(view.source).toBeUndefined();
    expect(view.evidence.filter(({ kind }) => kind === 'source')).toEqual([]);
    expect(violations).toEqual([]);
});
