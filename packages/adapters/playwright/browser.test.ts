import { randomUUID } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { ActionSpec, Effect, Scope, Observation } from '@ade/contracts';
import type { Permit } from '@ade/ports';
import { PlaywrightAdapter, PlaywrightRuntime } from './index.js';

const app = `<main>
<h1>Overview</h1>
<form aria-label="Draft" onsubmit="return false">
<label>Title<input required minlength="2" oninput="document.getElementById('save').disabled=!this.value"></label>
<button disabled id="save">Save</button>
<select aria-label="Color" onchange="document.getElementById('paint').hidden=false">
<option>Blue</option><option>Amber</option></select>
<button hidden id="paint">Paint</button>
</form>
<section aria-label="First"><button>Open</button></section>
<section aria-label="Second"><button>Open</button></section>
<button>Ambiguous</button><button>Ambiguous</button>
<div onmouseenter="document.getElementById('hint').hidden=false">Hover here</div>
<button hidden id="hint">Hint</button>
<button onclick="document.querySelector('dialog').showModal()">Open modal</button>
<dialog aria-label="Preferences"><button>Inside dialog</button></dialog>
<button onclick="document.body.setAttribute('aria-busy','true'); setTimeout(()=>{ document.querySelector('h1').textContent='Loaded';document.body.removeAttribute('aria-busy')},350)">Slow</button>
<iframe title="Panel" srcdoc="<button onclick='this.textContent=&quot;Switched&quot;'>Switch</button>"></iframe>
<a href="/after" target="_blank">Next</a>
<button onclick="fetch('/items',{method:'POST'})">Post</button>
</main>`;
const secrets = `<h1>alex@example.com</h1><input type="password" value="plainpassword">
<input autocomplete="one-time-code" value="913772">
<button aria-label="Authorization Bearer xyz"></button><a href="/after?key=abc123">Route</a>`;
let foreignRequests = 0;
const requests: string[] = [];
let origin = '',
    foreign = '';
const outside = createServer((_request, response) => {
    foreignRequests++;
    response.end();
});
function values(
    key: string,
    secret: string,
    person: string,
    member: string,
    report = 'Daily'
): string {
    return `<h1>Options</h1><style>*{font:16px monospace}td,dd,span{width:200px}</style>
<table><tr><th>API token</th><td>${key}</td></tr></table><p>Report: ${report}</p>
<dl><dt>Temporary password</dt><dd>${secret}</dd></dl><div><span>성명</span> <span>${person}</span></div>
<p><b>${member}</b>님 반갑습니다</p>`;
}
let crowd = 0;
const paths: Record<string, string> = {
    '/': app,
    '/after': '<h1>Another tab</h1>',
    '/private': secrets,
    '/infinite': '<p aria-busy="true">Loading</p><button>View</button>',
    '/settings': values('k9X2-mP4q', 'Xy7!kd92', 'Kim', '김하늘'),
    '/settings-changed': values('a1B3-cD5e', 'Qw4!er56', 'Lee', '박바다'),
    '/settings-harmless': values('k9X2-mP4q', 'Xy7!kd92', 'Kim', '김하늘', 'Weekly'),
    '/long': `<h1>Long</h1>${'<p>Some text</p>'.repeat(1600)}<table>${'<tr><td>1</td><td>2</td></tr>'.repeat(200)}</table>
        <footer><a href="/after">Terms</a><button>Contact</button><input aria-label="Newsletter"></footer>`,
    '/crowded':
        `<h1>Crowded</h1>${'<p>Some text</p>'.repeat(400)}${'<button>Open</button>'.repeat(700)}`.replaceAll(
            'Open',
            () => `Open ${String(crowd++)}`
        ),
    '/workers': `<h1>Workers</h1><script>new SharedWorker('/shared.js'); new Worker('/worker.js');</script>`,
};
const scripts: Record<string, string> = {
    '/shared.js': `onconnect = () => fetch('/from-shared', { method: 'POST' });`,
    '/worker.js': `fetch('/from-worker', { method: 'POST' }).catch(() => 0);
new WebSocket(location.origin.replace('http', 'ws') + '/from-socket');`,
};
function serve(url: string, response: ServerResponse) {
    const redirects: Record<string, string> = {
        '/redirect': '/middle',
        '/middle': '/after',
        '/bounce': '/bounce2',
        '/bounce2': foreign,
    };
    const location = redirects[url];
    if (location !== undefined) {
        response.writeHead(302, { location });
        response.end();
        return;
    }
    const script = scripts[url];
    const type = script === undefined ? 'text/html' : 'text/javascript';
    response.writeHead(200, { 'content-type': type + '; charset=utf-8' });
    response.end(script ?? paths[url] ?? 'OK');
}
const web = createServer((request, response) => {
    const path = request.url ?? '/';
    requests.push([request.method, path].join(' '));
    serve(path, response);
});
async function listen(server: typeof web) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const info = server.address();
    if (info === null || typeof info === 'string') throw new Error('No port');
    return 'http://127.0.0.1:' + String(info.port);
}

const browser = new PlaywrightAdapter();
function scope(): Scope {
    return {
        serviceId: 'private-test',
        environment: 'sandbox',
        isolated: true,
        origin,
        role: 'tester',
        ai: false,
        screenshots: true,
        allow: ['input', 'ui', 'create', 'read'],
        policyVersion: 1,
    };
}
async function start(path = '/', settings = scope()) {
    await browser.open(origin + path, settings);
    return browser.observe();
}
function find(snapshot: Observation, name: string, kind: ActionSpec['kind'] = 'click') {
    const spec = snapshot.actions.find((a) => a.name === name && a.kind === kind);
    if (!spec) throw new Error('Missing control ' + name);
    return spec;
}
function permit(o: Observation, a: ActionSpec, effect: Effect = 'ui'): Permit {
    return {
        revision: o.revision,
        attemptId: randomUUID(),
        candidateId: a.id,
        expiresAt: Date.now() + 5000,
        effect,
    };
}
async function act(o: Observation, a: ActionSpec, effect: Effect = 'ui') {
    expect(await browser.dispatch(a, permit(o, a, effect))).toEqual({ status: 'sent' });
    return browser.observe();
}
beforeAll(async () => {
    origin = await listen(web);
    foreign = await listen(outside);
});
afterAll(async () => {
    await browser.close();
    web.close();
    outside.close();
});

it('binds by accessible name and region, defers ambiguities and changes form availability without changing identity', async () => {
    const before = await start();
    expect(before.stable).toBe(true);
    expect(before.actions.filter((a) => a.name === 'Open').map((a) => a.context)).toEqual([
        'section First',
        'section Second',
    ]);
    const ambiguous = find(before, 'Ambiguous');
    expect(ambiguous.ambiguous).toBe(true);
    expect(await browser.dispatch(ambiguous, permit(before, ambiguous))).toMatchObject({
        status: 'rejected',
    });
    expect(find(before, 'Save').disabled).toBe(true);
    const title = find(before, 'Title', 'fill');
    expect(title.constraints).toContain('minlength=2');
    const filled = await act(before, title, 'input');
    expect(find(filled, 'Save')).toMatchObject({
        id: find(before, 'Save').id,
        disabled: false,
        submit: true,
    });
    const option = filled.actions.find((a) => a.option === 'Amber');
    expect(option).toBeDefined();
    if (!option) throw new Error('option');
    const painted = await act(filled, option, 'input');
    expect(find(painted, 'Paint')).toBeDefined();
    const screenshot = await browser.screenshot();
    expect(Buffer.from(screenshot?.data.subarray(0, 4) ?? []).toString()).toBe('RIFF');
    const places = screenshot?.spots.map((spot) => spot.actionId);
    expect(places).toContain(find(painted, 'Paint').id);
});

it('discovers hidden menus on hover, modal escape, delayed updates, nested frames and new tabs', async () => {
    const startPage = await start();
    expect(startPage.actions.some((a) => a.name === 'Hint')).toBe(false);
    const hover = await act(startPage, find(startPage, 'Hover here', 'hover'));
    expect(find(hover, 'Hint')).toBeDefined();
    const dialog = await act(hover, find(hover, 'Open modal'));
    expect(dialog.dialogs).toContain('Preferences');
    expect(find(dialog, 'Inside dialog').context).toContain('dialog');
    const dismissed = await act(dialog, find(dialog, 'Preferences', 'press'));
    expect(dismissed.dialogs).toHaveLength(0);
    const delayed = await act(dismissed, find(dismissed, 'Slow'));
    expect(delayed.headings).toContain('Loaded');
    const frame = find(delayed, 'Switch');
    expect(frame.context).toContain('frame Panel');
    const toggled = await act(delayed, frame);
    expect(find(toggled, 'Switched')).toBeDefined();
    const tab = await act(toggled, find(toggled, 'Next'), 'read');
    expect(tab.headings).toContain('Another tab');
});

it('finds the controls below a long text', async () => {
    const o = await start('/long');
    expect(find(o, 'Terms').href).toBe(origin + '/after');
    expect(find(o, 'Contact').disabled).toBe(false);
    expect(find(o, 'Newsletter', 'fill').role).toBe('textbox');
});

it('BUSY-COMPUTER-02 reads every control of a crowded page', async () => {
    const o = await start('/crowded');
    expect(o.actions.filter(({ name }) => name.startsWith('Open '))).toHaveLength(700);
});

it('excludes controls hidden behind a native modal', async () => {
    const page = await start();
    const dialog = await act(page, find(page, 'Open modal'));
    expect(dialog.actions.some((a) => a.name === 'Open modal')).toBe(false);
    expect(dialog.actions.some((a) => a.name === 'Inside dialog')).toBe(true);
});
it('rejects stale, expired and reused permits, and altered actions', async () => {
    const page = await start();
    const item = find(page, 'Slow');
    const ticket = permit(page, item);
    expect(await browser.dispatch(item, { ...ticket, expiresAt: 0 })).toMatchObject({
        status: 'rejected',
    });
    const next = await browser.observe();
    expect(await browser.dispatch(item, ticket)).toMatchObject({ status: 'rejected' });
    expect(await browser.dispatch({ ...item, name: 'Other' }, permit(next, item))).toMatchObject({
        status: 'rejected',
    });
    const snapshot = await browser.observe();
    const valid = permit(snapshot, item);
    expect(await browser.dispatch(item, valid)).toMatchObject({ status: 'sent' });
    const again = await browser.observe();
    expect(await browser.dispatch(item, { ...valid, revision: again.revision })).toMatchObject({
        status: 'rejected',
    });
});

it('blocks unapproved writes and sends exactly one approved sandbox POST', async () => {
    requests.length = 0;
    const readOnly = await start('/', {
        ...scope(),
        isolated: false,
        environment: 'unknown',
        screenshots: false,
    });
    expect(await browser.screenshot()).toBeUndefined();
    const item = find(readOnly, 'Post');
    expect(await browser.dispatch(item, permit(readOnly, item, 'create'))).toMatchObject({
        status: 'rejected',
    });
    expect(await browser.dispatch(item, permit(readOnly, item, 'ui'))).toMatchObject({
        status: 'unknown',
    });
    expect(requests).not.toContain('POST /items');
    const approved = await start();
    const result = await act(approved, find(approved, 'Post'), 'create');
    expect(result.network).toContainEqual({ method: 'POST', path: '/items', status: 200 });
    expect(requests.filter((v) => v === 'POST /items')).toHaveLength(1);
});

it('strips private values and query strings, suppresses credentials screenshots', async () => {
    const page = await start('/private');
    expect(JSON.stringify(page)).not.toMatch(/alex|plainpassword|913772|xyz|abc123/);
    expect(await browser.screenshot()).toBeUndefined();
});

it('rejects cross-origin and write URLs, inspects every redirect hop', async () => {
    await expect(browser.open(foreign, scope())).rejects.toThrow('blocked-navigation');
    await expect(start('/?action=delete')).rejects.toThrow('blocked-navigation');
    const redirected = await start('/redirect');
    expect(redirected.headings).toContain('Another tab');
    await expect(start('/bounce')).rejects.toThrow();
    expect(foreignRequests).toBe(0);
});
it('blocks addresses that change a record, but not pages with similar names', async () => {
    for (const path of ['/?op=removeUser', '/leave/7/approve', '/orders/7/archive', '/plan/cancel'])
        await expect(start(path)).rejects.toThrow('blocked-navigation');
    for (const path of ['/archive', '/cancellation-policy', '/removable-parts'])
        expect(await start(path)).toMatchObject({ stable: true });
});
it('gives workers no way around the network guard', async () => {
    requests.length = 0;
    await start('/workers');
    await new Promise((done) => setTimeout(done, 1000));
    expect(requests).toContain('GET /worker.js');
    expect(requests.filter((item) => item.includes('/from-'))).toEqual([]);
});
it('refuses the write of a control that may only be explored', async () => {
    requests.length = 0;
    const settings = { ...scope(), environment: 'sandbox', isolated: true } as const;
    const page = await start('/', { ...settings, allow: ['read', 'ui', 'update'] });
    const post = find(page, 'Post');
    const limited: Permit = { ...permit(page, post, 'update'), withoutWrite: true };
    expect(await browser.dispatch(post, limited)).toEqual({
        status: 'rejected',
        reason: 'ownership-unconfirmed',
    });
    expect(requests).not.toContain('POST /items');
});
it('covers a private value next to its label in a screenshot', async () => {
    await start('/settings');
    const hidden = await browser.screenshot();
    await start('/settings-changed');
    // Only the values differ, so equal pictures prove that none of them is visible.
    expect(await browser.screenshot()).toEqual(hidden);
    await start('/settings-harmless');
    expect(await browser.screenshot()).not.toEqual(hidden);
});
it('marks a busy UI inconclusive after a bounded observation window', async () => {
    const page = await start('/infinite');
    expect(page.stable).toBe(false);
    const item = find(page, 'View');
    expect(await browser.dispatch(item, permit(page, item))).toMatchObject({ status: 'rejected' });
});

it('BUSY-COMPUTER-01 closes the browser without waiting for its process', async () => {
    const launch = vi.spyOn(chromium, 'launch');
    const runtime = new PlaywrightRuntime({ root: tmpdir() });
    const own = runtime.browser();
    await own.open(origin + '/', scope());
    const [launched] = launch.mock.settledResults;
    launch.mockRestore();
    if (launched?.type !== 'fulfilled') throw new Error('No browser');
    const process = launched.value;
    const close = process.close.bind(process);
    process.close = async () => {
        await close();
        await new Promise(() => {
            /* The process never ends. */
        });
    };
    await runtime.close();
    expect(process.isConnected()).toBe(false);
});
