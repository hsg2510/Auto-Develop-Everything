import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat, writeFile, chmod } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createSocket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { sessionSchema, type LoginPlan, type Scope } from '@ade/contracts';
import type { CredentialSource, LoginAssistPort, LoginWindow, SessionRequest } from '@ade/ports';
import { quit } from './chromium.js';
import { PlaywrightRuntime, type PlaywrightRuntimeOptions } from './index.js';
import { signInAddress } from './privacy.js';

// A small cookie-session service. Its accounts exist only inside this file.
const users: Record<string, { pass: string; role: string }> = {
    alice: { pass: 'fixture-pass-alice', role: 'Editor' },
    bob: { pass: 'fixture-pass-bob', role: 'Viewer' },
    carol: { pass: 'fixture-pass-carol', role: 'Editor' },
};
const sessions = new Map<string, string>();
const posts: string[] = [];
function html(response: ServerResponse, body: string, status = 200): void {
    response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html>' + body);
}
function redirect(response: ServerResponse, location: string, cookie?: string): void {
    response.writeHead(303, {
        location,
        ...(cookie === undefined ? {} : { 'set-cookie': cookie }),
    });
    response.end();
}
async function form(request: IncomingMessage): Promise<URLSearchParams> {
    let body = '';
    for await (const chunk of request) body += String(chunk);
    return new URLSearchParams(body);
}
function signIn(response: ServerResponse, user: string, then = '/app'): void {
    const id = randomUUID();
    sessions.set(id, user);
    redirect(response, then, `sid=${id}; HttpOnly; Path=/; SameSite=Lax`);
}
// A login provider with a session, a script and a form of its own, on another host.
const providerPosts: string[] = [];
const providerSecret = 'provider-session-of-a-person';
async function provide(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://provider');
    const back = origin + '/callback?code=fixture-grant';
    if (url.pathname === '/look.js') {
        response.writeHead(200, { 'content-type': 'text/javascript' });
        response.end("document.querySelector('button').disabled = false");
    } else if (request.method === 'POST') {
        const fields = await form(request);
        providerPosts.push(fields.get('user') ?? '');
        redirect(response, back, `person=${providerSecret}; HttpOnly; Path=/`);
    } else
        html(
            response,
            `<title>Provider</title><form method="post"><label>User <input name="user"></label>
<label>Password <input name="pass" type="password"></label><button disabled>Go</button></form><script src="/look.js"></script>`
        );
}
// A shop whose members find the logout only inside a closed menu.
let offered = true;
let shopOnly = false;
const shop = (member: boolean) =>
    `<header>${member ? '<a href="/shop">My page</a><div hidden><a href="/logout">Log out</a></div>' : ''}
${!member && offered ? '<a href="/member-login">Log in</a>' : ''}</header><h1>Shop</h1>`;
const loginPage = `<title>Sign in</title><form method="post" action="/login"><label>User <input name="user"></label>
<label>Password <input name="pass" type="password"></label><button>Go</button></form>`;
const tabLogin = `<title>Sign in</title><form onsubmit="sessionStorage.setItem('user','alice');location='/tab-only';return false">
<label>User <input name="user"></label><label>Password <input name="pass" type="password"></label><button>Go</button></form>`;
// A page without a form element whose request is answered with a redirect.
const scriptLogin = `<title>Sign in</title><label>Email <input type="email" name="user"></label>
<label>Password <input type="password"></label><button>Show</button><button onclick="send()">Log in</button><script>
async function send() {
    const [user, pass] = [...document.querySelectorAll('input')].map((field) => field.value);
    const reply = await fetch('/login', { method: 'POST', body: new URLSearchParams({ user, pass }) });
    if (reply.ok) location = '/app';
}</script>`;
const tabOnly = `<h1>Tab</h1><script>if (sessionStorage.getItem('user')) document.write('<button>Log out</button>Editor');
else location.replace('/tab-login')</script>`;
async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://local');
    const id = /(?:^|; )sid=([^;]+)/.exec(request.headers.cookie ?? '')?.[1] ?? '';
    const user = sessions.get(id);
    if (request.method === 'POST') {
        const fields = await form(request);
        posts.push(url.pathname);
        const name = url.pathname === '/code' ? 'carol' : (fields.get('user') ?? '');
        if (url.pathname === '/code' && fields.get('code') === '424242') signIn(response, name);
        else if (users[name]?.pass !== fields.get('pass')) redirect(response, '/login?failed=1');
        else if (name === 'carol') redirect(response, '/code');
        else signIn(response, name);
        return;
    }
    const account = user === undefined ? undefined : users[user];
    const routes: Record<string, () => void> = {
        '/login': () => {
            html(response, loginPage);
        },
        '/shop': () => {
            html(response, shop(user !== undefined));
        },
        '/member-login': () => {
            html(response, `<h1>Log in</h1><a href="${providerOrigin}/authorize">Continue</a>`);
        },
        '/leaking-login': () => {
            html(response, loginPage.replace('/login', providerOrigin + '/authorize'));
        },
        '/callback': () => {
            if (url.searchParams.get('code') === 'fixture-grant')
                signIn(response, 'alice', '/shop');
            else redirect(response, '/member-login');
        },
        '/code': () => {
            html(
                response,
                `<form method="post"><label>One-time code <input name="code" autocomplete="one-time-code"></label><button>Go</button></form>`
            );
        },
        '/tab-login': () => {
            html(response, tabLogin);
        },
        '/tab-only': () => {
            html(response, tabOnly);
        },
        '/script-login': () => {
            html(response, scriptLogin);
        },
    };
    const page = routes[shopOnly && url.pathname === '/' ? '/shop' : url.pathname];
    if (page) page();
    else if (account)
        html(
            response,
            `<header><span>${account.role}</span><button>Log out</button></header><main><h1>Hello ${String(user)}</h1></main>`
        );
    else redirect(response, '/login?next=' + url.pathname);
}
const service = () =>
    createServer((request, response) => {
        answer(request, response).catch(() => response.end());
    });
const web = service();
const other = service();
const provider = createServer((request, response) => {
    provide(request, response).catch(() => response.end());
});
let origin = '';
let otherOrigin = '';
let providerOrigin = '';
let root = '';
const open: PlaywrightRuntime[] = [];
const windows: Browser[] = [];

async function listen(server: ReturnType<typeof service>): Promise<string> {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('No port');
    return `http://127.0.0.1:${String(address.port)}`;
}
async function freePort(): Promise<number> {
    const socket = createSocket().listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const address = socket.address();
    socket.close();
    if (address === null || typeof address === 'string') throw new Error('No port');
    return address.port;
}
function scope(changes: Partial<Scope> = {}): Scope {
    return {
        serviceId: 'members',
        environment: 'sandbox',
        isolated: true,
        origin,
        role: 'guest',
        ai: false,
        screenshots: false,
        allow: ['read', 'ui'],
        policyVersion: 2,
        ...changes,
    };
}
function request(changes: Partial<SessionRequest> = {}): SessionRequest {
    const login: LoginPlan = {
        role: 'editor',
        account: 'primary',
        label: 'Editor',
        policy: 'auto',
    };
    return {
        scope: scope(),
        login,
        loginUrl: origin + '/login',
        protectedUrl: origin + '/app',
        attended: false,
        ...changes,
    };
}
function account(id: string, secret = users[id]?.pass ?? ''): CredentialSource {
    return { read: () => ({ id, secret }) };
}
function runtime(options: Partial<PlaywrightRuntimeOptions> = {}): PlaywrightRuntime {
    const created = new PlaywrightRuntime({
        root,
        lockFile: path.join(root, 'window.lock'),
        loginTimeoutMs: 8000,
        ...options,
    });
    open.push(created);
    return created;
}
/** A window that a separate controller, standing in for the user, can reach. */
async function operated(headless = true): Promise<{
    launchWindow: () => Promise<Browser>;
    user: (address?: string) => Promise<Page>;
    window: () => Browser | undefined;
}> {
    const port = await freePort();
    let window: Browser | undefined;
    return {
        launchWindow: async () => {
            window = await chromium.launch({
                headless,
                args: [`--remote-debugging-port=${String(port)}`, '--window-size=500,400'],
            });
            windows.push(window);
            return window;
        },
        window: () => window,
        user: async (address = 'login') => {
            await vi.waitFor(() => {
                expect(window).toBeDefined();
            }, 10_000);
            const controller = await chromium.connectOverCDP(`http://127.0.0.1:${String(port)}`);
            windows.push(controller);
            return vi.waitFor(
                () => {
                    const pages = controller.contexts().flatMap((context) => context.pages());
                    const page = pages.find((item) => item.url().includes(address));
                    if (!page) throw new Error('Window not ready');
                    return page;
                },
                { timeout: 10_000, interval: 50 }
            );
        },
    };
}
async function type(page: Page, name: string, pass = users[name]?.pass ?? ''): Promise<void> {
    await page.getByLabel('User').fill(name);
    await page.getByLabel('Password').fill(pass);
    await page.getByRole('button', { name: 'Go' }).click();
}
const never = () => new AbortController().signal;

beforeAll(async () => {
    origin = await listen(web);
    otherOrigin = await listen(other);
    // Cookies belong to a host, whatever its port, so the provider needs another name.
    const address = await listen(provider);
    providerOrigin = address.replace('127.0.0.1', 'localhost');
});
beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'ade-sessions-'));
    sessions.clear();
    posts.length = 0;
    providerPosts.length = 0;
    offered = true;
    shopOnly = false;
});
afterEach(async () => {
    await Promise.all(open.splice(0).map((item) => item.close()));
    await Promise.all(windows.splice(0).map((item) => quit(item).catch(() => null)));
    await rm(root, { recursive: true, force: true });
});
afterAll(() => {
    web.close();
    other.close();
    provider.close();
});

it('signs in with a sandbox test account, stores it privately and reuses it later', async () => {
    const first = runtime({ credentials: account('alice') });
    const outcome = await first.sessions.ensure(request(), never());
    if (outcome.status !== 'valid') throw new Error(JSON.stringify(outcome));
    expect(sessionSchema.parse(outcome.session)).toMatchObject({
        role: 'editor',
        account: 'primary',
        status: 'Valid',
        method: 'test-account',
        signals: ['protected-page-open', 'logout-visible', 'account-label-visible'],
        expiresAt: null,
    });
    const folder = path.join(root, 'sessions');
    const names = await readdir(folder);
    expect(names).toEqual([outcome.session.id + '.json']);
    const file = path.join(folder, names[0] ?? '');
    const [folderInfo, fileInfo] = await Promise.all([stat(folder), stat(file)]);
    expect(folderInfo.mode & 0o777).toBe(0o700);
    expect(fileInfo.mode & 0o777).toBe(0o600);
    const cookie = [...sessions.keys()][0] ?? '';
    expect(await readFile(file, 'utf8')).toContain(cookie);
    expect(JSON.stringify(outcome)).not.toMatch(new RegExp(`${cookie}|fixture-pass|alice`));

    const browser = first.browser();
    await browser.open(origin + '/app', scope(), outcome.session);
    const page = await browser.observe();
    expect(page).toMatchObject({ access: { kind: 'signed-in' }, headings: ['Hello alice'] });

    // Another process has no credentials and still finds the session.
    await first.close();
    posts.length = 0;
    const second = runtime();
    const again = await second.sessions.ensure(request(), never());
    expect(again).toMatchObject({ status: 'valid', session: { method: 'saved' } });
    expect(posts).toEqual([]);
});

it('signs in through a scripted page whose request is redirected', async () => {
    const client = runtime({ credentials: account('alice') });
    const outcome = await client.sessions.ensure(
        request({ loginUrl: origin + '/script-login' }),
        never()
    );
    expect(outcome).toMatchObject({ status: 'valid', session: { method: 'test-account' } });
    expect(posts).toEqual(['/login']);
});

it('discards a session that the server no longer accepts', async () => {
    const client = runtime({ credentials: account('alice') });
    const outcome = await client.sessions.ensure(request(), never());
    if (outcome.status !== 'valid') throw new Error('Expected a session');
    sessions.clear();
    const browser = client.browser();
    await browser.open(origin + '/app', scope(), outcome.session);
    const wall = await browser.observe();
    expect(wall.access?.kind).toBe('login-required');

    const other = runtime();
    expect(await other.sessions.ensure(request(), never())).toEqual({
        status: 'needs-user',
        kind: 'LoginRequired',
        reason: 'session-expired',
    });
    expect(await readdir(path.join(root, 'sessions'))).toEqual([]);
    const renewed = await client.sessions.ensure(request(), never());
    expect(renewed).toMatchObject({ status: 'valid', session: { method: 'test-account' } });
    if (renewed.status !== 'valid') return;
    await client.sessions.discard(renewed.session, scope({ serviceId: 'someone-else' }));
    expect(await readdir(path.join(root, 'sessions'))).toHaveLength(1);
    await client.sessions.discard(renewed.session, scope());
    expect(await readdir(path.join(root, 'sessions'))).toEqual([]);
    await expect(browser.open(origin + '/app', scope(), renewed.session)).rejects.toThrow(
        'session-unavailable'
    );
});

it('rejects another account and never stores it', async () => {
    const client = runtime({ credentials: account('bob') });
    const expected = { status: 'needs-user', kind: 'LoginRequired', reason: 'wrong-account' };
    expect(await client.sessions.ensure(request(), never())).toEqual(expected);
    expect(existsSync(path.join(root, 'sessions'))).toBe(false);
    // The refused account is not submitted a second time.
    expect(await client.sessions.ensure(request(), never())).toEqual(expected);
    expect(posts).toEqual(['/login']);
});

it('accepts an unnamed account without claiming an account signal', async () => {
    const client = runtime({ credentials: account('bob') });
    const login: LoginPlan = { role: 'member', account: 'primary', policy: 'auto' };
    const outcome = await client.sessions.ensure(request({ login }), never());
    expect(outcome).toMatchObject({
        status: 'valid',
        session: { signals: ['protected-page-open', 'logout-visible'] },
    });
});

it('submits a wrong test password once and keeps every value out of the answer', async () => {
    const client = runtime({ credentials: account('alice', 'fixture-wrong-secret') });
    const outcome = await client.sessions.ensure(request(), never());
    expect(outcome).toMatchObject({ status: 'needs-user', reason: 'test-account-rejected' });
    expect(JSON.stringify(outcome)).not.toMatch(/alice|fixture/);
    await client.sessions.ensure(request(), never());
    expect(posts).toEqual(['/login']);
});

it('uses a test account only in an isolated sandbox', async () => {
    const read = vi.fn(() => ({ id: 'alice', secret: 'unused' }));
    const client = runtime({ credentials: { read } });
    for (const changes of [{ isolated: false }, { environment: 'staging' }] as const)
        expect(
            await client.sessions.ensure(request({ scope: scope(changes) }), never())
        ).toMatchObject({ status: 'needs-user', reason: 'no-session' });
    expect(read).not.toHaveBeenCalled();
    expect(posts).toEqual([]);
});

it('refuses requests that cannot be checked', async () => {
    const client = runtime();
    const login: LoginPlan = { role: 'editor', account: 'primary', policy: 'never' };
    const cases: [Partial<SessionRequest>, string][] = [
        [{ login }, 'login-disabled'],
        [{ loginUrl: otherOrigin + '/login' }, 'login-outside-origin'],
        [{ offeredUrl: otherOrigin + '/shop' }, 'login-outside-origin'],
        [{ protectedUrl: otherOrigin + '/app' }, 'invalid-protected-address'],
        [{ protectedUrl: origin + '/login' }, 'invalid-protected-address'],
    ];
    for (const [changes, reason] of cases)
        expect(await client.sessions.ensure(request(changes), never())).toEqual({
            status: 'unavailable',
            reason,
        });
    expect(await client.sessions.ensure(request(), AbortSignal.abort())).toEqual({
        status: 'unavailable',
        reason: 'aborted',
    });
});

it('stops at a one-time code without a user and lets the user finish it in the same window', async () => {
    const { launchWindow, user } = await operated();
    // Asked only after the test account has reached the code page.
    const assist = vi.fn(() => Promise.resolve('declined' as const));
    const assistant = { name: 'skydive', available: () => Promise.resolve(true), assist } as const;
    const credentials = account('carol');
    const client = runtime({ credentials, launchWindow, assistants: [assistant] });
    expect(await client.sessions.ensure(request(), never())).toEqual({
        status: 'needs-user',
        kind: 'MfaRequired',
        reason: 'mfa',
    });
    expect(assist).not.toHaveBeenCalled();
    posts.length = 0;
    const waiting = client.sessions.ensure(request({ attended: true }), never());
    const page = await user('/code');
    await vi.waitFor(() => {
        expect(assist).toHaveBeenCalledOnce();
    }, 5000);
    await page.getByLabel('One-time code').fill('424242');
    await page.getByRole('button').click();
    expect(await waiting).toMatchObject({ status: 'valid', session: { method: 'user' } });
    expect(posts).toEqual(['/login', '/code']);
});

it('asks again before every request whether the address is still public', async () => {
    let moved = false;
    const reachable = vi.fn(() =>
        moved ? Promise.reject(new Error('Local or private target')) : Promise.resolve()
    );
    const browser = runtime({ reachable }).browser();
    await browser.open(origin + '/', scope());
    expect(reachable).toHaveBeenCalledWith(new URL(origin + '/'));
    moved = true;
    await expect(browser.open(origin + '/', scope())).rejects.toThrow();
    await browser.close();
});

it('hides the login page while an assistant works', async () => {
    const { launchWindow, user, window } = await operated();
    const answer = Promise.withResolvers<'returned'>();
    const skydive: LoginAssistPort = {
        name: 'skydive',
        available: () => Promise.resolve(true),
        assist: () => answer.promise,
    };
    const client = runtime({ launchWindow, assistants: [skydive] });
    const waiting = client.sessions.ensure(request({ attended: true }), never());
    await user();
    await vi.waitFor(async () => {
        const [context] = window()?.contexts() ?? [];
        const last = context?.pages().at(-1);
        expect(last?.url()).toBe('about:blank');
        expect(await last?.title()).toMatch(/^\[ADE-[A-Z\d]{6}\]/u);
    });
    answer.resolve('returned');
    await vi.waitFor(() => {
        expect(window()?.contexts()[0]?.pages()).toHaveLength(1);
    });
    await type(await user(), 'alice');
    expect(await waiting).toMatchObject({ status: 'valid', session: { method: 'skydive' } });
});

it('lets the user sign in through the dedicated window and asks an assistant only once', async () => {
    const { launchWindow, user, window } = await operated();
    const seen: LoginWindow[] = [];
    const skydive: LoginAssistPort = {
        name: 'skydive',
        available: () => Promise.resolve(true),
        assist: (target) => {
            seen.push(target);
            return Promise.resolve('returned');
        },
    };
    const client = runtime({ launchWindow, assistants: [skydive, skydive] });
    const waiting = client.sessions.ensure(request({ attended: true }), never());
    const page = await user();
    await vi.waitFor(() => {
        expect(seen).toHaveLength(1);
    });
    expect(seen[0]).toMatchObject({ origin });
    expect(await page.title()).toContain(seen[0]?.title ?? 'missing');
    // The assistant's answer alone proves nothing.
    expect(existsSync(path.join(root, 'sessions'))).toBe(false);
    await type(page, 'alice');
    expect(await waiting).toMatchObject({ status: 'valid', session: { method: 'skydive' } });
    expect(seen).toHaveLength(1);
    expect(window()?.isConnected()).toBe(false);
    expect(existsSync(path.join(root, 'window.lock'))).toBe(false);
});

it('continues without a broken assistant and is not held up by a hanging one', async () => {
    const { launchWindow, user } = await operated();
    const broken: LoginAssistPort = {
        name: 'skydive',
        available: () => Promise.reject(new Error('missing')),
        assist: () => Promise.resolve('failed'),
    };
    const client = runtime({ launchWindow, assistants: [broken] });
    const waiting = client.sessions.ensure(request({ attended: true }), never());
    await type(await user(), 'alice');
    expect(await waiting).toMatchObject({ status: 'valid', session: { method: 'user' } });

    sessions.clear();
    const next = await operated();
    const assist = vi.fn(
        () =>
            new Promise<never>(() => {
                /* Never answers. */
            })
    );
    const hanging: LoginAssistPort = {
        name: 'skydive',
        available: () => Promise.resolve(true),
        assist,
    };
    const second = runtime({ launchWindow: next.launchWindow, assistants: [hanging] });
    const held = second.sessions.ensure(request({ attended: true }), never());
    const page = await next.user();
    await vi.waitFor(() => {
        expect(assist).toHaveBeenCalledOnce();
    });
    await page.close();
    expect(await held).toMatchObject({ status: 'needs-user', reason: 'window-closed' });
});

it('BUSY-COMPUTER-01 returns the login although the process of its window never ends', async () => {
    const { launchWindow, user } = await operated();
    const lingering = async () => {
        const browser = await launchWindow();
        const close = browser.close.bind(browser);
        vi.spyOn(browser, 'close').mockImplementationOnce(async () => {
            await close();
            await new Promise(() => {
                /* The process never ends. */
            });
        });
        return browser;
    };
    const client = runtime({ launchWindow: lingering });
    const waiting = client.sessions.ensure(request({ attended: true }), never());
    await type(await user(), 'alice');
    expect(await waiting).toMatchObject({ status: 'valid', session: { method: 'user' } });
    expect(existsSync(path.join(root, 'window.lock'))).toBe(false);
});

it('rejects the wrong account in the attended window', async () => {
    const { launchWindow, user } = await operated();
    const client = runtime({ launchWindow });
    const waiting = client.sessions.ensure(request({ attended: true }), never());
    await type(await user(), 'bob');
    expect(await waiting).toMatchObject({ status: 'needs-user', reason: 'wrong-account' });
    expect(existsSync(path.join(root, 'sessions'))).toBe(false);
});

it('ends when the window closes, the browser quits, time runs out or the run is cancelled', async () => {
    const closed = await operated();
    const first = runtime({ launchWindow: closed.launchWindow });
    const closing = first.sessions.ensure(request({ attended: true }), never());
    const page = await closed.user();
    await page.close();
    expect(await closing).toMatchObject({ status: 'needs-user', reason: 'window-closed' });

    const quit = await operated();
    const second = runtime({ launchWindow: quit.launchWindow });
    const quitting = second.sessions.ensure(request({ attended: true }), never());
    await quit.user();
    await quit.window()?.close();
    const ended = await quitting;
    expect(ended).toMatchObject({ status: 'needs-user' });
    expect(JSON.stringify(ended)).toMatch(/browser-closed|window-closed/);

    const idle = await operated();
    const third = runtime({ launchWindow: idle.launchWindow, loginTimeoutMs: 600 });
    expect(await third.sessions.ensure(request({ attended: true }), never())).toEqual({
        status: 'needs-user',
        kind: 'LoginRequired',
        reason: 'login-timeout',
    });

    const abort = new AbortController();
    const cancelled = await operated();
    const fourth = runtime({ launchWindow: cancelled.launchWindow });
    const cancelling = fourth.sessions.ensure(request({ attended: true }), abort.signal);
    await cancelled.user();
    abort.abort();
    expect(await cancelling).toEqual({ status: 'unavailable', reason: 'aborted' });
    expect(existsSync(path.join(root, 'window.lock'))).toBe(false);
});

it('opens one attended window per desktop and survives a stale lock', async () => {
    const { launchWindow, user } = await operated();
    const first = runtime({ launchWindow });
    const second = runtime({ launchWindow: () => Promise.reject(new Error('must not open')) });
    const waiting = first.sessions.ensure(request({ attended: true }), never());
    const page = await user();
    expect(await second.sessions.ensure(request({ attended: true }), never())).toEqual({
        status: 'unavailable',
        reason: 'desktop-busy',
    });
    await page.close();
    await waiting;
    const until = Date.now() + 60_000;
    const lock = path.join(root, 'window.lock');
    await writeFile(lock, JSON.stringify({ pid: 2 ** 30, token: 'gone', until }));
    expect(await second.sessions.ensure(request({ attended: true }), never())).toEqual({
        status: 'unavailable',
        reason: 'window-unavailable',
    });
});

it('does not store a login that only the open window remembers', async () => {
    const { launchWindow, user } = await operated();
    const client = runtime({ launchWindow });
    const waiting = client.sessions.ensure(
        request({
            attended: true,
            loginUrl: origin + '/tab-login',
            protectedUrl: origin + '/tab-only',
        }),
        never()
    );
    await type(await user(), 'alice');
    const outcome = await waiting;
    expect(outcome.status).not.toBe('valid');
    expect(existsSync(path.join(root, 'sessions'))).toBe(false);
});

it('separates accounts, services and roles, also while they run concurrently', async () => {
    const accounts: CredentialSource = {
        read: (_scope, { role }) => {
            const id = role === 'editor' ? 'alice' : 'bob';
            return { id, secret: users[id]?.pass ?? '' };
        },
    };
    const client = runtime({ credentials: accounts });
    const viewer: LoginPlan = {
        role: 'viewer',
        account: 'second',
        label: 'Viewer',
        policy: 'auto',
    };
    const [editorSession, viewerSession, repeated] = await Promise.all([
        client.sessions.ensure(request(), never()),
        client.sessions.ensure(request({ login: viewer }), never()),
        client.sessions.ensure(request(), never()),
    ]);
    if (editorSession.status !== 'valid' || viewerSession.status !== 'valid')
        throw new Error('Expected two sessions');
    // The second worker reused the login that the first one had just finished.
    expect(repeated).toMatchObject({ status: 'valid', session: { method: 'saved' } });
    expect(posts).toEqual(['/login', '/login']);
    expect(editorSession.session.id).not.toBe(viewerSession.session.id);

    const [guest, editor, reader] = [client.browser(), client.browser(), client.browser()];
    await Promise.all([
        guest.open(origin + '/app', scope()),
        editor.open(origin + '/app', scope(), editorSession.session),
        reader.open(origin + '/app', scope(), viewerSession.session),
    ]);
    const pages = await Promise.all([guest.observe(), editor.observe(), reader.observe()]);
    expect(pages.map((page) => page.headings[0])).toEqual([undefined, 'Hello alice', 'Hello bob']);
    // Closing one port leaves the shared process and the other contexts alone.
    await editor.close();
    const still = await reader.observe();
    expect(still.access?.kind).toBe('signed-in');

    const ref = editorSession.session;
    const foreign = [
        scope({ serviceId: 'elsewhere' }),
        scope({ environment: 'staging' }),
        scope({ origin: otherOrigin }),
    ];
    for (const target of foreign)
        await expect(editor.open(target.origin + '/app', target, ref)).rejects.toThrow(
            'session-unavailable'
        );
    for (const wrong of [
        { ...ref, role: 'viewer' },
        { ...ref, id: '../window' },
    ])
        await expect(editor.open(origin + '/app', scope(), wrong)).rejects.toThrow(
            'session-unavailable'
        );
    await client.close();
    await expect(client.browser().open(origin + '/app', scope())).rejects.toThrow('browser-closed');
});

it('forgets a session file that other users could read', async () => {
    const client = runtime({ credentials: account('alice') });
    const outcome = await client.sessions.ensure(request(), never());
    if (outcome.status !== 'valid') throw new Error('Expected a session');
    const file = path.join(root, 'sessions', outcome.session.id + '.json');
    await chmod(file, 0o644);
    await expect(client.browser().open(origin + '/app', scope(), outcome.session)).rejects.toThrow(
        'session-unavailable'
    );
    expect(existsSync(file)).toBe(false);
});

/** The user follows the login offer of the shop to the provider and signs in there. */
async function visitProvider() {
    shopOnly = true;
    const { launchWindow, user } = await operated();
    const client = runtime({ launchWindow });
    const login: LoginPlan = { role: 'member', account: 'primary', policy: 'auto' };
    const { protectedUrl: _none, ...plain } = request({
        login,
        loginUrl: origin + '/member-login',
    });
    const wanted = { ...plain, offeredUrl: origin + '/shop' };
    const waiting = client.sessions.ensure({ ...wanted, attended: true }, never());
    const page = await user('member-login');
    await page.getByRole('link', { name: 'Continue' }).click();
    await type(page, 'somebody', 'typed-by-the-user');
    return { client, wanted, outcome: await waiting };
}
it('lets the user sign in at another provider and keeps only what the service stored', async () => {
    const { client, wanted, outcome } = await visitProvider();
    if (outcome.status !== 'valid') throw new Error(JSON.stringify(outcome));
    // The logout is hidden, so the missing offer has to tell that somebody is signed in.
    expect(outcome.session).toMatchObject({
        method: 'user',
        signals: ['start-page-open', 'login-offer-gone'],
    });
    expect(providerPosts).toEqual(['somebody']);
    const stored = await readFile(
        path.join(root, 'sessions', outcome.session.id + '.json'),
        'utf8'
    );
    expect(stored).toContain([...sessions.keys()][0]);
    expect(stored).not.toMatch(new RegExp(`${providerSecret}|localhost|typed-by-the-user`));

    const browser = client.browser();
    await browser.open(origin + '/shop', scope(), outcome.session);
    const { actions } = await browser.observe();
    expect(actions.map(({ name }) => name)).toContain('My page');
    // The exploration itself never leaves the service.
    await expect(browser.open(providerOrigin + '/authorize', scope())).rejects.toThrow();
    expect(await client.sessions.ensure(wanted, never())).toMatchObject({
        status: 'valid',
        session: { method: 'saved' },
    });
    sessions.clear();
    expect(await client.sessions.ensure(wanted, never())).toMatchObject({
        status: 'needs-user',
        reason: 'session-expired',
    });
});
it('takes a missing login offer for a session only while visitors still see it', async () => {
    const { client, wanted, outcome } = await visitProvider();
    expect(outcome.status).toBe('valid');
    offered = false;
    expect(await client.sessions.ensure(wanted, never())).toMatchObject({
        status: 'needs-user',
        reason: 'session-unconfirmed',
    });
});
it('never sends a test account to another host', async () => {
    const client = runtime({ credentials: account('alice') });
    const target = request({ loginUrl: origin + '/leaking-login' });
    expect(await client.sessions.ensure(target, never())).toMatchObject({ status: 'needs-user' });
    expect(providerPosts).toEqual([]);
});
it('keeps a person who signs in on the web away from this computer', () => {
    const home = 'https://shop.example';
    expect(signInAddress('https://accounts.example.com/login', home)).toBe(true);
    expect(signInAddress('http://accounts.example.com/login', home)).toBe(false);
    expect(signInAddress('https://user:secret@accounts.example.com/', home)).toBe(false);
    expect(signInAddress('file:///etc/hosts', home)).toBe(false);
    for (const host of ['localhost', 'app.localhost', '127.0.0.1:8080', '[::1]'])
        expect(signInAddress(`https://${host}/`, home)).toBe(false);
    expect(signInAddress('http://localhost:9000/', 'http://127.0.0.1:8000')).toBe(true);
});

it('hands over a real visible window', async () => {
    const { launchWindow, user } = await operated(false);
    const client = runtime({ launchWindow });
    const waiting = client.sessions.ensure(request({ attended: true }), never());
    await type(await user(), 'alice');
    expect(await waiting).toMatchObject({ status: 'valid', session: { method: 'user' } });
});
