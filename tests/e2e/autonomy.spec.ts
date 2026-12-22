import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { createAgent } from '@ade/bootstrap';
import { reportSchema, type ReportView } from '@ade/contracts';
import { budgetOverruns, duplicateWork, evaluateAutonomy } from '@ade/evaluator';
import { Terminal, type Answer, type Request } from './support/terminal.js';

const names = (view: ReportView, role?: string) =>
    view.features
        .filter(({ roles = [] }) => role === undefined || roles.includes(role))
        .map(({ name }) => name);
const human = [
    { kind: 'project', name: '가을 특별전 준비', owner: 'human', present: true, edited: false },
    { kind: 'project', name: '어린이 체험 주간', owner: 'human', present: true, edited: false },
];
function asked({ requests }: Answer, kind: string): Request {
    const request = requests.find((item) => item.kind === kind && item.status === 'Waiting');
    if (!request) throw new Error('No open request: ' + kind);
    return request;
}
function waits(terminal: Terminal, kind: string): boolean {
    const sql = "SELECT 1 FROM intervention WHERE kind=? AND status='Waiting'";
    return terminal.query(sql, kind).length > 0;
}
/** Everything a person or a model could read. Only the session vault may hold cookies. */
async function published(root: string): Promise<string> {
    const entries = await readdir(root, { recursive: true, withFileTypes: true });
    const files = entries.filter((entry) => {
        return entry.isFile() && path.relative(root, entry.parentPath) !== 'sessions';
    });
    const texts = await Promise.all(
        files.map(async (f) => readFile(path.join(f.parentPath, f.name), 'latin1'))
    );
    return texts.join('\n');
}
async function cookies(root: string): Promise<readonly string[]> {
    const folder = path.join(root, 'sessions');
    const files = await readdir(folder);
    const saved = files.filter((file) => file.endsWith('.json'));
    const states = await Promise.all(
        saved.map(async (file) => readFile(path.join(folder, file), 'utf8'))
    );
    return states.flatMap((text) =>
        Array.from(text.matchAll(/"value":"([^"]{8,})"/gu), ([, value = '']) => value)
    );
}

test('public tour → login request → own data → permission request → cleanup, from the CLI', async ({
    page,
}) => {
    await using terminal = await Terminal.open();
    const { portal, root } = terminal;
    const guest = { account: false } as const;

    // The public part runs first. The protected part becomes a request instead of a failure.
    const tour = terminal.explore(['--max-actions', '300'], guest);
    await terminal.until('login request', tour.process, () => waits(terminal, 'LoginRequired'));
    const { runId } = terminal;
    const login = asked(await terminal.ask(['requests', runId]), 'LoginRequired');
    expect(login.guide).not.toBe('');
    const paused = await terminal.ask(['pause', runId]);
    expect(paused.status).toBe('Paused');
    await tour.exit;
    const before = await terminal.view(
        await terminal.ask(['report', paused.serviceId, '--run', runId])
    );
    expect(names(before)).toContain('전시 둘러보기');
    expect(names(before)).not.toContain('프로젝트 만들기');
    expect(before.attempts.every(({ role }) => role === undefined)).toBe(true);

    // Saying that the login happened is not enough. A verified session is.
    const claimed = await terminal.ask(['resolve', login.requestId, '--recheck'], guest);
    expect(claimed.requests.map(({ status }) => status)).toEqual(['Waiting']);
    const verified = await terminal.ask(['resolve', login.requestId, '--recheck']);
    expect(verified.requests.map(({ status }) => status)).toEqual(['Resolved']);

    // The vault opens while the run is alive. Everything else goes on in the meantime.
    const member = terminal.launch(['resume', runId]);
    await terminal.until('permission request', member.process, () =>
        waits(terminal, 'PermissionRequired')
    );
    const locked = asked(await terminal.ask(['requests', runId]), 'PermissionRequired');
    portal.grantVault();
    const opened = await terminal.ask(['resolve', locked.requestId, '--recheck']);
    expect(opened.requests).toContainEqual(
        expect.objectContaining({ requestId: locked.requestId, status: 'Resolved' })
    );
    const receipt = terminal.read(await member.exit);
    expect(receipt.status).toBe('Finished');
    const view = await terminal.view(receipt);

    const found = names(view, 'member');
    expect(found).toEqual(expect.arrayContaining(['프로젝트 만들기', '작업 추가', '완료 처리']));
    // Visible only on a page that a project of this run opened.
    expect(found).toContain('참여자 구성');
    expect(found).toContain('보존 환경 기록');
    expect(view.attempts.slice(0, before.attempts.length)).toEqual(before.attempts);

    const { creation, cleanup, ...rest } = evaluateAutonomy(view, {
        records: portal.records(),
        humanChanges: portal.humanChanges(),
    });
    expect(creation).toMatchObject({ rate: 1 });
    expect(cleanup).toMatchObject({ rate: 1 });
    expect(rest).toMatchObject({ duplicateRecords: 0, humanChanges: 0, ledgerErrors: [] });
    expect(portal.created()).toBeGreaterThanOrEqual(2);
    expect(portal.remaining()).toBe(0);
    expect(portal.records().filter(({ owner }) => owner === 'human')).toEqual(human);
    expect(portal.violations()).toEqual([]);

    // Both reports show the same revision, and every piece of evidence is intact.
    const folder = path.join(root, view.serviceId, runId);
    await page.goto(pathToFileURL(path.join(folder, 'index.html')).href);
    const payload = await page.locator('script#report-data').textContent();
    expect(reportSchema.parse(JSON.parse(payload ?? 'null'))).toEqual(view);
    for (const { path: file, sha256 } of view.evidence) {
        const bytes = await readFile(path.join(folder, file));
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256);
    }
    const text = await published(root);
    const { id, secret } = portal.accounts.member;
    const tokens = await cookies(root);
    expect(tokens.length).toBeGreaterThan(0);
    for (const value of [id, secret, ...tokens]) expect(text.includes(value)).toBe(false);
});

test('four workers share one budget and one account without doing work twice', async () => {
    await using terminal = await Terminal.open({ latencyMs: 80 });
    const { portal } = terminal;
    const run = terminal.explore(['--max-actions', '200', '--workers', '4']);
    const view = await terminal.view(terminal.read(await run.exit));
    const workers = view.autonomy?.workers.filter(({ tasks }) => tasks > 0) ?? [];
    expect(workers.length).toBeGreaterThan(1);
    expect(view.run.used).toBe(view.attempts.length);
    expect(budgetOverruns(view)).toEqual([]);
    expect(duplicateWork(view).acrossWorkers).toBe(0);
    expect(portal.created()).toBeGreaterThan(0);
    expect([portal.remaining(), portal.duplicates(), portal.humanChanges()]).toEqual([0, 0, 0]);
});

test('a worker that lost its lease cannot store its late result', async () => {
    await using terminal = await Terminal.open();
    const { portal, root } = terminal;
    const { id, secret } = portal.accounts.member;
    // The CLI has no option for the lease time, so this one uses the same library directly.
    process.env['ADE_LOGIN_ID'] = id;
    process.env['ADE_LOGIN_SECRET'] = secret;
    const agent = createAgent({
        root,
        leaseMs: 1800,
        probe: (at, attempt) => {
            if (at !== 'reserved' || attempt?.effect !== 'create' || attempt.role !== 'member')
                return;
            if (portal.created() === 0) portal.delayNextCreate(9000);
        },
    });
    try {
        const { serviceId, runId } = await agent.explore({
            url: portal.url + '/projects',
            profile: 'test',
            allowLocal: true,
            environment: 'sandbox',
            isolated: true,
            allow: ['input', 'unknown', 'create', 'update', 'delete'],
            login: { role: 'member', account: 'primary', policy: 'auto' },
            maxActions: 170,
            workers: 2,
        });
        const file = path.join(root, serviceId, runId, 'feature-map.json');
        const view = reportSchema.parse(JSON.parse(await readFile(file, 'utf8')));
        const late = view.attempts.find(
            ({ effect, role }) => effect === 'create' && role === 'member'
        );
        const stale = view.autonomy?.workers.reduce((sum, worker) => sum + worker.stale, 0);
        expect(stale).toBeGreaterThanOrEqual(1);
        // The other worker found the record and linked it to the attempt that made it.
        expect(late).toMatchObject({ status: 'Observed', reason: 'reconciled' });
        expect([portal.duplicates(), portal.humanChanges(), portal.remaining()]).toEqual([0, 0, 0]);
    } finally {
        agent.close();
        delete process.env['ADE_LOGIN_ID'];
        delete process.env['ADE_LOGIN_SECRET'];
    }
});
