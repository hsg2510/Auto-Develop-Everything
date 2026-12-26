import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { QaBrowserRuntime } from './index.js';
import { Site } from './testing/site.js';
import {
    account,
    click,
    done,
    fill,
    nobody,
    outlineOf,
    pathOf,
    signalsOf,
    target,
    unique,
    visit,
} from './testing/visits.js';

const site = new Site();
const other = new Site();
const refused: string[] = [];
const runtime = new QaBrowserRuntime({
    accounts: { read: (role) => (role === 'member' ? account : undefined) },
    reachable: (url) => {
        if (url.pathname !== '/private-network') return Promise.resolve();
        refused.push(url.pathname);
        return Promise.reject(new Error('private ' + url.href));
    },
});
const open = (path: string, start?: Parameters<typeof visit>[3]) =>
    visit(runtime, site, path, start);
function unavailable(reason: string) {
    return { status: 'failed', reason };
}

const shop = `<h1>목록</h1><input aria-label="이름"><button onclick="add()">추가</button><ul></ul>
<script>const list = () => JSON.parse(localStorage.list ?? '[]');
const draw = () => { document.querySelector('ul').innerHTML = list().map((x) => '<li>' + x + '</li>').join(''); };
function add() { localStorage.list = JSON.stringify([...list(), document.querySelector('input').value]); draw(); }
draw();</script>`;
const hashes = `<h1></h1><script>const show = () => { document.querySelector('h1').textContent = 'Screen ' + location.hash; };
addEventListener('hashchange', show); show();</script>`;
const saving = (
    pause: number
) => `<h1></h1><button onclick="setTimeout(save, ${String(pause)})">저장</button>
<script>const show = async () => { document.querySelector('h1').textContent = await (await fetch('/value-${String(pause)}')).text(); };
const save = async () => { await fetch('/save-${String(pause)}', { method: 'POST' }); await show(); }; show();</script>`;

const saved = new Set<string>();
function slowSave(name: string, wait: number) {
    let value = '비어 있음';
    site.answer('/value-' + name, (_request, response) => response.end(value));
    site.answer('/save-' + name, (request, response) => {
        // As on a real server, a request that the browser gives up is not carried out.
        const timer = setTimeout(() => {
            value = '저장된 값';
            saved.add(name);
            response.end();
        }, wait);
        request.socket.on('close', () => {
            clearTimeout(timer);
        });
    });
}

beforeAll(async () => {
    await Promise.all([site.start(), other.start()]);
    site.page('/', '<h1>Home</h1>').page('/shop', shop).page('/routes', hashes);
    slowSave('0', 2000);
    slowSave('180', 1000);
    slowSave('600', 1000);
    site.page('/slow-save', saving(0)).page('/late-save', saving(180));
    site.page('/later-save', saving(600));
});
afterAll(async () => {
    await runtime.close();
    await Promise.all([site.stop(), other.stop()]);
});

describe.concurrent('a visit', () => {
    it('keeps the data of parallel visits apart and its own after a reload', async () => {
        const [one, two] = await Promise.all([
            open('/shop', { unique: 'qa000001' }),
            open('/shop', { unique: 'qa000002' }),
        ]);
        await Promise.all(
            [one, two].map(async (browser) => {
                expect(await browser.act(fill('이름', '우유 {{unique}}'))).toEqual(done);
                expect(await browser.act(click('button', '추가'))).toEqual(done);
                expect(await browser.act({ kind: 'reload' })).toEqual(done);
                const page = await browser.read();
                expect(page.outline).toContain('- listitem: 우유 {{unique}}');
                expect(page).toMatchObject({ path: '/shop', title: 'Demo', whole: true });
            })
        );
        expect(await one.holds({ kind: 'count', text: '우유 {{unique}}', count: 1 })).toBe(true);
        expect(await one.holds({ kind: 'text', text: 'qa000002', present: false })).toBe(true);
        // Opening again starts from nothing.
        await one.open({ entry: site.origin, path: '/shop', role: 'member', unique });
        expect(await one.holds({ kind: 'text', text: '우유', present: false })).toBe(true);
    });

    it('never shows the access token of the entry', async () => {
        const token = 'T0ken-value-77';
        site.page(
            '/enter',
            `<h1></h1><a href="/enter?token=${token}">again</a><script>
            const given = new URLSearchParams(location.search).get('token') ?? location.hash.slice(7);
            if (given) sessionStorage.token = given;
            document.querySelector('h1').textContent = 'Hello ' + sessionStorage.token;
            setTimeout(() => { throw new Error('Bad ' + sessionStorage.token); });</script>`
        );
        for (const entry of [`/enter?token=${token}`, `/enter#token=${token}`]) {
            const browser = await open('/enter', { entry });
            const page = await browser.read();
            expect(page.path).toBe('/enter');
            expect(page.outline).toContain('Hello [secret]');
            expect(page.signals).toEqual([{ kind: 'page-error', detail: 'Bad [secret]' }]);
            expect(await browser.holds({ kind: 'address', path: '/enter' })).toBe(true);
            await browser.act({ kind: 'open', path: '/' });
            await browser.act({ kind: 'back' });
            expect(JSON.stringify(await browser.read())).not.toContain(token);
        }
    });

    it('signs in with placeholders and shows neither the account nor the password', async () => {
        site.page(
            '/login',
            `<label>아이디<input id="user"></label><label>비밀번호<input id="pass" type="password" placeholder="8자 이상"></label>
            <button onclick="document.querySelector('p').textContent = user.value + ' 님, ' + pass.value;
            history.replaceState(0, '', '?user=' + encodeURIComponent(user.value))">로그인</button><p></p>`
        );
        const browser = await open('/login');
        await browser.act(fill('아이디', '{{account.id}}'));
        await browser.act(fill('비밀번호', 'x1'));
        expect(await outlineOf(browser)).toContain('- text: [secret]');
        await browser.act(fill('비밀번호', '{{account.secret}}'));
        await browser.act(click('button', '로그인'));
        const page = await browser.read();
        expect(page.outline).toContain('{{account.id}} 님, {{account.secret}}');
        expect(page.path).toBe('/login?user={{account.id}}');
        expect(JSON.stringify(page)).not.toMatch(/demo@example|demo%40|Corr3ct/u);
        expect(
            await browser.holds({
                kind: 'value',
                target: target('textbox', '비밀번호'),
                value: '{{account.secret}}',
            })
        ).toBe(true);
        const picture = await browser.capture();
        expect(
            Buffer.from(picture ?? [])
                .subarray(8, 12)
                .toString()
        ).toBe('WEBP');
    });

    it('says when a role has no account', async () => {
        const browser = await open('/shop', { role: 'guest' });
        expect(await browser.act(fill('이름', '{{account.id}}'))).toEqual(
            unavailable('account-missing')
        );
        expect(await browser.holds({ kind: 'text', text: '{{account.id}}', present: false })).toBe(
            false
        );
        expect(await browser.act(fill('이름', '{{something}}'))).toEqual(done);
        const value = { target: target('textbox', '이름'), value: '{{something}}' };
        expect(await browser.holds({ kind: 'value', ...value })).toBe(true);
    });

    it('follows addresses that differ only in the hash', async () => {
        const browser = await open('/routes#/runs', { entry: '/routes' });
        expect(await browser.holds({ kind: 'text', text: 'Screen #/runs', present: true })).toBe(
            true
        );
        expect(await browser.act({ kind: 'open', path: '/routes#/list?page=2' })).toEqual(done);
        expect(await pathOf(browser)).toBe('/routes#/list?page=2');
        expect(await browser.holds({ kind: 'address', path: '/routes#/list' })).toBe(true);
        expect(await browser.holds({ kind: 'address', path: '/routes' })).toBe(false);
        await browser.act({ kind: 'back' });
        expect(await browser.holds({ kind: 'text', text: 'Screen #/runs', present: true })).toBe(
            true
        );
        expect(await browser.act({ kind: 'open', path: '/routes#/runs' })).toEqual(done);
    });

    it('opens a page once when the entry already leads there', async () => {
        site.page('/single', '<h1>Single</h1>');
        const browser = await open('/single', { entry: '/single?token=abcdef12' });
        expect(site.count('GET /single')).toBe(1);
        expect(await pathOf(browser)).toBe('/single');
    });

    it('treats a missing page as a page and a broken one as unavailable', async () => {
        site.page('/broken', '<h1>Oops</h1>', 503);
        site.answer('/empty', (_request, response) => response.writeHead(404).end());
        const browser = await open('/nothing');
        expect(await outlineOf(browser)).toContain('Nothing here');
        expect(await browser.act({ kind: 'open', path: '/empty' })).toEqual(done);
        expect(await browser.act({ kind: 'open', path: '/broken' })).toEqual(
            unavailable('page-unavailable')
        );
        expect(await signalsOf(browser)).toEqual([
            { kind: 'server-error', detail: 'GET /broken → 503' },
        ]);
        const closed = { entry: 'http://127.0.0.1:59998/?token=abcdef12', path: '/', unique };
        expect(await browser.open({ ...closed, role: 'member' })).toEqual(
            unavailable('page-unavailable')
        );
    });

    it('waits for a redirect that the page makes while it loads', async () => {
        site.page('/moved', `<script>location.replace('/shop')</script>`);
        const browser = await open('/moved');
        expect(await pathOf(browser)).toBe('/shop');
    });

    it.each([
        ['at once', '/slow-save', '0'],
        ['after a moment', '/late-save', '180'],
        ['by itself some time later', '/later-save', '600'],
    ])('does not cut off a change that is sent %s', async (_when, path, name) => {
        const browser = await open(path);
        expect(await browser.holds({ kind: 'text', text: '비어 있음', present: true })).toBe(true);
        expect(await browser.act(click('button', '저장'))).toEqual(done);
        // Only the last page still looks quiet when the step ends. Leaving it waits longer.
        expect(saved.has(name)).toBe(name !== '600');
        expect(await browser.act({ kind: 'reload' })).toEqual(done);
        expect(await browser.holds({ kind: 'text', text: '저장된 값', present: true })).toBe(true);
    });

    it('goes on with a page that never stands still', async () => {
        site.answer('/events', (_request, response) => {
            response.writeHead(200, { 'content-type': 'text/event-stream' });
            response.write('data: 1\n\n');
        });
        site.answer('/poll', () => {
            /* Never answers. */
        });
        site.page(
            '/restless',
            `<p></p><button onclick="this.textContent = 'Clicked'">Go</button><script>
            setInterval(() => { document.querySelector('p').textContent = Math.random(); }, 40);
            new EventSource('/events'); fetch('/poll');</script>`
        );
        const browser = await open('/restless');
        const started = Date.now();
        expect(await browser.act(click('button', 'Go'))).toEqual(done);
        expect(Date.now() - started).toBeLessThan(7000);
        expect(await browser.holds({ kind: 'text', text: 'Clicked', present: true })).toBe(true);
    });

    it('fails instead of waiting when nothing is open', async () => {
        const browser = runtime.browser();
        await expect(browser.act({ kind: 'reload' })).rejects.toThrow('browser-not-open');
        await browser.open({ entry: site.origin, path: '/', role: 'member', unique });
        const pending = browser.holds({ kind: 'text', text: 'Never', present: true });
        const rejected = expect(pending).resolves.toBe(false);
        await browser.close();
        await rejected;
        await browser.close();
        await expect(browser.read()).rejects.toThrow('browser-not-open');
        await expect(browser.holds({ kind: 'clean', signal: 'page-error' })).rejects.toThrow();
        await expect(browser.capture()).rejects.toThrow('browser-not-open');
    });
});

describe.concurrent('requests', () => {
    it('reads other hosts but changes nothing there', async () => {
        const port = new URL(other.origin).port;
        site.page(
            '/outside',
            `<button onclick="send()">Send</button><p></p><script>
            const get = (url, method) => fetch(url, { method, mode: 'no-cors' }).then(() => 'ok', () => 'no');
            async function send() { const answers = [await get('http://localhost:${port}/loopback', 'POST'),
            await get('http://outside.invalid/api/7?key=1', 'POST'), await get('/private-network', 'GET')];
            await new Promise((end) => { new WebSocket('ws://outside.invalid/live').onclose = end; });
            document.querySelector('p').textContent = answers.join(' ');
            fetch('http://outside.invalid/again', { method: 'DELETE' }); }</script>`
        );
        const browser = await open('/outside');
        await browser.act(click('button', 'Send'));
        expect(await browser.holds({ kind: 'text', text: 'ok no no', present: true })).toBe(true);
        expect(other.count('POST /loopback')).toBe(1);
        expect(refused).toEqual(['/private-network']);
        // The page error about the refused request is no error of the page.
        expect(await signalsOf(browser)).toEqual([
            { kind: 'write-blocked', detail: 'POST outside.invalid' },
            { kind: 'write-blocked', detail: 'WebSocket outside.invalid' },
            { kind: 'write-blocked', detail: 'DELETE outside.invalid' },
        ]);
        expect(await browser.holds({ kind: 'clean', signal: 'page-error' })).toBe(true);
    });

    it('stays on the page when a form would send data away', async () => {
        site.page(
            '/form',
            `<h1>Form</h1><form method="post" action="http://outside.invalid/"><button>Send</button></form>`
        );
        const browser = await open('/form');
        expect(await browser.act(click('button', 'Send'))).toEqual(done);
        const page = await browser.read();
        expect(page.path).toBe('/form');
        expect(page.signals).toMatchObject([{ kind: 'write-blocked' }]);
    });

    it('connects the sockets of the service', async () => {
        const server = new Site();
        await server.start();
        const socket = `ws://127.0.0.1:${new URL(server.origin).port}/live`;
        site.page(
            '/socket',
            `<p>waiting</p><script>new WebSocket('${socket}').onmessage = (event) => { document.querySelector('p').textContent = event.data; };</script>`
        );
        server.upgrade((request, connection) => {
            const key = String(request.headers['sec-websocket-key']);
            const accept = createHash('sha1')
                .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
                .digest('base64');
            connection.write(
                `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
            );
            connection.write(Buffer.from([0x81, 5, ...Buffer.from('hello')]));
        });
        const browser = await open('/socket');
        expect(await browser.holds({ kind: 'text', text: 'hello', present: true })).toBe(true);
        await browser.close();
        await server.stop();
    });

    it('notices failures of the server and of scripts', async () => {
        site.answer('/api/lists/7/items/qa12ab34', (_request, response) =>
            response.writeHead(500).end()
        );
        site.page(
            '/failing',
            `<button onclick="fetch('/api/lists/7/items/qa12ab34?key=1', { method: 'PUT' }); console.error('only a note')">Save</button>
            <button onclick="null.name">Break</button>`
        );
        const browser = await open('/failing');
        expect(await browser.holds({ kind: 'clean', signal: 'server-error' })).toBe(true);
        await browser.act(click('button', 'Save'));
        expect(await browser.holds({ kind: 'clean', signal: 'server-error' })).toBe(false);
        expect(await browser.holds({ kind: 'clean', signal: 'page-error' })).toBe(true);
        await browser.act(click('button', 'Break'));
        await browser.act(click('button', 'Break'));
        const { signals } = await browser.read();
        expect(signals.map(({ kind }) => kind)).toEqual(['server-error', 'page-error']);
        expect(signals[0]?.detail).toBe('PUT /api/lists/:id/items/{{unique}} → 500');
        expect(signals[1]?.detail).toMatch(/^Cannot read properties of null/u);
    });

    it('comes back when a link leaves the service', async () => {
        other.page('/', '<h1>Elsewhere</h1>');
        site.page(
            '/links',
            `<h1>Links</h1><a href="${other.origin}/">Same tab</a><a target="_blank" href="${other.origin}/">New tab</a>
            <a href="http://outside.invalid/">Offline</a><a target="_blank" href="/two">Second</a><a target="_blank" href="/file">File</a>`
        );
        site.page('/two', '<h1>Two</h1><button onclick="window.close()">Close</button>');
        site.answer('/file', (_request, response) => {
            response.writeHead(200, { 'content-disposition': 'attachment; filename="a.txt"' });
            response.end('text');
        });
        const browser = await open('/links');
        for (const name of ['Same tab', 'New tab', 'Offline']) {
            expect(await browser.act(click('link', name))).toEqual(unavailable('left-service'));
            const page = await browser.read();
            expect(page.path).toBe('/links');
            expect(page.outline).toContain('Links');
        }
        expect(await browser.act(click('link', 'File'))).toEqual(done);
        expect(await pathOf(browser)).toBe('/links');
        expect(await browser.act({ kind: 'resize', screen: 'phone' })).toEqual(done);
        expect(await browser.act(click('link', 'Second'))).toEqual(done);
        expect(await pathOf(browser)).toBe('/two');
        expect(await browser.act(click('button', 'Close'))).toEqual(done);
        expect(await pathOf(browser)).toBe('/links');
    });
});

/** Processes that this test process has started. */
function children(): readonly string[] {
    const { stdout } = spawnSync('pgrep', ['-P', String(process.pid)], { encoding: 'utf8' });
    return stdout.split('\n').filter((line) => line !== '');
}
it('starts again after a crash, but not after it was closed', async () => {
    const before = children();
    const own = new QaBrowserRuntime({ accounts: { read: nobody } });
    const browser = await visit(own, site, '/');
    for (const id of children()) if (!before.includes(id)) process.kill(Number(id), 'SIGKILL');
    await expect(browser.read()).rejects.toThrow('page-unavailable');
    const again = { entry: site.origin, path: '/', role: 'member', unique };
    expect(await browser.open(again)).toEqual(done);
    await own.close();
    await expect(browser.read()).rejects.toThrow('page-unavailable');
    await expect(browser.open(again)).rejects.toThrow('browser-unavailable');
});
it('BUSY-COMPUTER-01 closes the browser without waiting for its process', async () => {
    const launch = vi.spyOn(chromium, 'launch');
    const own = new QaBrowserRuntime({ accounts: { read: nobody } });
    await visit(own, site, '/');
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
    await own.close();
    expect(process.isConnected()).toBe(false);
});
