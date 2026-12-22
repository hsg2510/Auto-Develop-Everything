import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import type { ActionSpec, Observation, Scope } from '@ade/contracts';
import { ChromiumProcess } from './chromium.js';
import { PlaywrightAdapter } from './index.js';
import { LiveBook } from './live.js';
import { SessionVault } from './vault.js';

const button = `<button onclick="document.querySelector('h1').textContent='Opened'">Open panel</button>`;
const pages: Record<string, string> = {
    '/clock': `<h1>Desk</h1><p role="status" aria-label="Clock"></p>${button}<script>
let i=0;const t=document.querySelector('p');setInterval(()=>{t.textContent='tick '+(++i)},1000)</script>`,
    '/counter': `<h1>Desk</h1><p id="count"></p>${button}<script>
let i=0;setInterval(()=>{count.textContent='tick '+(++i)},50)</script>`,
    '/feed': `<h1>Desk</h1><section><h2>News</h2><ul id="list"></ul></section>${button}<script>
new EventSource('/stream').addEventListener('news',(event)=>{const li=document.createElement('li');
li.innerHTML='Item '+event.data+' <button>Show '+event.data+'</button>';list.prepend(li)})</script>`,
    '/steps': `<h1>Desk</h1>${button}<div id="box"></div><script>
setTimeout(()=>{box.textContent='Loading'},100);setTimeout(()=>{box.textContent='Almost'},180);
setTimeout(()=>{box.innerHTML='<button>Loaded</button>'},900)</script>`,
    '/typing': `<h1>Desk</h1><button onclick="let i=0;const t=setInterval(()=>{answer.textContent+='word ';
if(++i===12)clearInterval(t)},60)">Ask</button><p id="answer" role="status"></p>`,
};
let connections = 0;
let received = 0;
const server = createServer((request, response) => {
    if (request.url !== '/stream') {
        response.writeHead(200, { 'content-type': 'text/html' }).end(pages[request.url ?? '']);
        return;
    }
    connections++;
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    const timer = setInterval(() => {
        response.write(`event: news\ndata: ${String(++received)}\n\n`);
    }, 150);
    request.on('close', () => {
        connections--;
        clearInterval(timer);
    });
});
let scope: Scope;
const shared = {
    process: new ChromiumProcess(),
    vault: new SessionVault(tmpdir()),
};
const browser = new PlaywrightAdapter(shared);
beforeAll(async () => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    scope = {
        serviceId: 'live',
        origin: 'http://127.0.0.1:' + String(port),
        environment: 'sandbox',
        role: 'guest',
        isolated: true,
        allow: ['read', 'ui', 'unknown'],
        ai: false,
        screenshots: false,
        policyVersion: 2,
    };
});
afterEach(() => browser.close());
afterAll(async () => {
    await shared.process.close();
    server.closeAllConnections();
    server.close();
});
function control(view: Observation, name: string): ActionSpec {
    const found = view.actions.filter((action) => action.name === name);
    expect(found).toHaveLength(1);
    return found[0]!;
}
async function look(path: string): Promise<Observation> {
    await browser.open(scope.origin + path, scope);
    return browser.observe();
}
async function use(view: Observation, name: string) {
    const action = control(view, name);
    return browser.dispatch(action, {
        attemptId: randomUUID(),
        candidateId: action.id,
        revision: view.revision,
        expiresAt: Date.now() + 8000,
        effect: 'unknown',
    });
}

it.concurrent.each([
    ['/clock', { name: 'Clock', source: 'timer', change: 'replace' }],
    ['/counter', { name: 'count', source: 'timer', change: 'replace' }],
    ['/feed', { name: 'News', source: 'stream', change: 'append' }],
])('separates the live part of %s from the rest', async (path, region) => {
    const own = new PlaywrightAdapter(shared);
    try {
        await own.open(scope.origin + path, scope);
        const view = await own.observe();
        expect(view).toMatchObject({ stable: true, live: [region] });
        expect(view.summary).not.toMatch(/tick|Item/);
        // The clock moves on in the meantime. That does not make the button another one.
        await delay(1100);
        const action = control(view, 'Open panel');
        const permit = {
            attemptId: randomUUID(),
            candidateId: action.id,
            revision: view.revision,
            expiresAt: Date.now() + 8000,
            effect: 'unknown',
        } as const;
        expect(await own.dispatch(action, permit)).toEqual({ status: 'sent' });
        const after = await own.observe();
        expect(after.headings).toContain('Opened');
    } finally {
        await own.close();
    }
});
it('takes the entries of a feed for one control and closes the stream with the page', async () => {
    const view = await look('/feed');
    expect(control(view, 'Show #').context).toContain('li 실시간 항목');
    await browser.close();
    await expect.poll(() => connections).toBe(0);
});
it('remembers live regions, so only the first visit has to wait for them', async () => {
    await look('/clock');
    const start = Date.now();
    const view = await look('/clock');
    expect(Date.now() - start).toBeLessThan(1500);
    expect(view.live).toMatchObject([{ name: 'Clock' }]);
});
it('does not take loading in steps for a live region', async () => {
    const view = await look('/steps');
    expect(view.live).toBeUndefined();
    await delay(1200);
    const later = await browser.observe();
    expect(later.actions).toHaveLength(2);
    expect(later.live).toBeUndefined();
});
it('waits for an answer that is written after an action and keeps it', async () => {
    const view = await look('/typing');
    expect(await use(view, 'Ask')).toEqual({ status: 'sent' });
    const after = await browser.observe();
    expect(after.live).toBeUndefined();
    expect(after.stable).toBe(true);
    expect(after.summary.match(/word/g)).toHaveLength(12);
});
it('keeps what it learned per page and looks at each clock once', () => {
    const book = new LiveBook();
    const region = { path: '#a', name: 'A', source: 'timer', change: 'replace' } as const;
    book.learn('http://x.test/rooms/12', [region]);
    expect(book.known('http://x.test/rooms/7')).toEqual([region]);
    expect(book.known('http://x.test/other')).toEqual([]);
    expect(book.watch('http://x.test/rooms/1', [1000, 50, 60_000])).toBe(3200);
    expect(book.watch('http://x.test/rooms/2', [1000])).toBe(0);
    // A fast clock can look still twice in a row, so its page gets a longer look as well.
    expect(book.watch('http://x.test/rooms/2', [90, 60_000])).toBe(1900);
    expect(book.watch('http://x.test/rooms/3', [90])).toBe(0);
    expect(book.watch('http://x.test/rooms/3', [60_000])).toBe(0);
});
