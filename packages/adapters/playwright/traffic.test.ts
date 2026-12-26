import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { Request } from 'playwright';
import { afterEach, beforeAll, afterAll, beforeEach, expect, it } from 'vitest';
import type { Scope } from '@ade/contracts';
import type { DispatchResult, Permit } from '@ade/ports';
import { paymentAddress } from './addresses.js';
import { PlaywrightAdapter } from './index.js';
import { OutsideFiles } from './outside.js';
import { Traffic } from './traffic.js';

let origin = '',
    foreign = '';
let limited = false;
const requests: string[] = [];
const outside: { readonly path: string; readonly headers: IncomingHttpHeaders }[] = [];
const post = (...urls: readonly string[]) =>
    urls.map((url) => `fetch('${url}',{method:'POST'})`).join(';');
const pages: Readonly<Record<string, () => string>> = {
    '/': () => `<h1>Shop</h1><link rel="stylesheet" href="/kept.css"><script src="/fresh.js"></script><script src="/old.js"></script>
<a href="javascript:void(0)" onclick="${post('/saved')}">Save it</a>
<button onclick="${post('/likes', '/counts')}">Like</button>
<button onclick="document.querySelector('p').hidden=false">Show size</button><p hidden>Large</p>
<button onclick="${post('/orders')}">Buy now</button>
<button onclick="${post(foreign + '/measure')}">Measure</button>
<a href="/counted">Visit</a>
<button onclick="fetch('/left',{method:'POST'}).then(()=>{location.href='/counted'})">Leave</button>`,
    '/counted': () => `<h1>Counted</h1><script>${post('/visits')}</script>`,
    '/pricing': () => '<h1>요금</h1>',
    '/pricing/counted': () => `<h1>요금</h1><script>${post('/stats')}</script>`,
    '/app': () => `<h1>홈</h1><script>
const show = (address) => { history.pushState(null, '', address); document.querySelector('h1').textContent = '요금'; };
const stats = () => fetch('/stats', { method: 'POST' }).catch(() => {});
const embed = () => { const frame = document.createElement('iframe'); frame.src = '${foreign}/video'; document.body.append(frame); };
const on = (event, ...steps) => { event.preventDefault(); for (const step of steps) step(); };
</script>
<a href="/pricing" onclick="on(event, () => show('/pricing'), stats)">Moved, then counted</a>
<a href="/pricing" onclick="on(event, stats, () => show('/pricing'))">Counted, then moved</a>
<a href="#/pricing" onclick="on(event, () => show('#/pricing'), stats)">Routed, then counted</a>
<a href="#/pricing" onclick="on(event, stats, () => show('#/pricing'))">Counted, then routed</a>
<a href="#/pricing?page=2" onclick="on(event, () => show('#/pricing?page=2'), stats)">Routed to a part, then counted</a>
<a href="#/pricing?page=2" onclick="on(event, stats, () => show('#/pricing?page=2'))">Counted, then routed to a part</a>
<a href="?page=2" onclick="on(event, () => show('?page=2'), stats)">Turned, then counted</a>
<a href="?page=2" onclick="on(event, stats, () => show('?page=2'))">Counted, then turned</a>
<a href="/pricing" onclick="on(event, () => show('/pricing'), embed)">Embedding</a>
<a href="/orders" onclick="on(event, () => fetch('/refresh', { method: 'POST' }).catch(() => show('/login')))">Renew</a>
<a href="/pricing/counted">Loaded, then counted</a>
<a href="/pricing" onclick="stats()">Counted, then loaded</a>
<a href="/likes" onclick="on(event, () => ${post('/likes')})">Stay</a>
<a href="#reviews" onclick="${post('/likes')}">Reviews</a>
<a href="/leaving" onclick="on(event, () => show('/leaving'), () => { location.href = '${foreign}/away'; }, stats)">Leave the service</a>
<a href="/leaving" onclick="on(event, () => window.open('${foreign}/away'), () => setTimeout(stats, 100))">Open the service</a>
<button onclick="show('/saved');${post('/items')}">Store</button>`,
    '/styled': () => `<h1>Styled</h1><link rel="stylesheet" href="${foreign}/look.css">
<script src="${foreign}/run.js"></script><button>Below</button><div class="cover">Cover</div>`,
};
const web = createServer((request, response) => {
    const path = request.url ?? '/';
    requests.push([request.method, path].join(' '));
    if (limited) response.writeHead(429).end('Too many');
    else if (path === '/kept.css')
        response
            .writeHead(200, { 'content-type': 'text/css', 'cache-control': 'public, max-age=600' })
            .end('h1{color:navy}');
    else if (path === '/old.js')
        response
            .writeHead(200, {
                'content-type': 'text/javascript',
                'last-modified': new Date(Date.now() - 24 * 60 * 60_000).toUTCString(),
            })
            .end('');
    else if (path.endsWith('.js'))
        response.writeHead(200, { 'content-type': 'text/javascript' }).end('');
    else
        response
            .writeHead(200, {
                'content-type': 'text/html; charset=utf-8',
                'set-cookie': 'visitor=1; Path=/',
            })
            .end(pages[path]?.() ?? 'OK');
});
const other = createServer((request, response) => {
    outside.push({ path: request.url ?? '', headers: request.headers });
    if (request.url === '/run.js')
        response
            .writeHead(200, { 'content-type': 'text/javascript' })
            .end(
                `const b=document.createElement('button');b.textContent='Made by a script';b.onclick=()=>fetch('/made',{method:'POST'});addEventListener('DOMContentLoaded',()=>document.body.append(b))`
            );
    else response.writeHead(200, { 'content-type': 'text/css' }).end('.cover{display:none}');
});
async function listen(server: Server): Promise<string> {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const info = server.address();
    if (info === null || typeof info === 'string') throw new Error('No port');
    return 'http://127.0.0.1:' + String(info.port);
}
beforeAll(async () => {
    origin = await listen(web);
    foreign = await listen(other);
});
afterAll(() => {
    web.close();
    other.close();
});
let browser: PlaywrightAdapter;
beforeEach(() => {
    browser = new PlaywrightAdapter();
    limited = false;
    requests.length = 0;
    outside.length = 0;
});
afterEach(async () => {
    await browser.close();
});
function scope(patch: Partial<Scope> = {}): Scope {
    return {
        serviceId: 'traffic-' + randomUUID(),
        environment: 'production',
        isolated: false,
        origin,
        role: 'guest',
        ai: false,
        screenshots: false,
        allow: ['read', 'ui'],
        policyVersion: 2,
        ...patch,
    };
}
const everything = {
    liveChanges: true,
    allow: ['read', 'ui', 'unknown', 'create', 'update'],
} as const;
async function click(name: string, more: Partial<Permit>): Promise<DispatchResult> {
    const page = await browser.observe();
    const spec = page.actions.find((action) => action.name === name);
    if (!spec) throw new Error('Missing control ' + name);
    const permit: Permit = {
        revision: page.revision,
        attemptId: randomUUID(),
        candidateId: spec.id,
        expiresAt: Date.now() + 5000,
        effect: 'unknown',
        ...more,
    };
    return browser.dispatch(spec, permit);
}
const count = (entry: string) => requests.filter((item) => item === entry).length;
const posts = () => requests.filter((item) => item.startsWith('POST'));

it('stops at once when the service asks for fewer requests', async () => {
    const target = scope();
    await browser.open(origin + '/', target);
    limited = true;
    await expect(browser.open(origin + '/after', target)).rejects.toThrow('rate-limited');
    const sent = requests.length;
    limited = false;
    await expect(browser.open(origin + '/', target)).rejects.toThrow('rate-limited');
    expect(requests).toHaveLength(sent);
});

it('fetches a file again only when the service does not allow keeping it', async () => {
    const target = scope();
    await browser.open(origin + '/', target);
    await browser.open(origin + '/', target);
    expect(count('GET /')).toBe(2);
    expect(count('GET /kept.css')).toBe(1);
    expect(count('GET /fresh.js')).toBe(2);
    // Nothing was said about this one, but it has not changed for a day.
    expect(count('GET /old.js')).toBe(1);
});

it('leaves the agreed time between pages', async () => {
    const target = scope({ paceMs: 700 });
    await browser.open(origin + '/', target);
    const start = Date.now();
    await browser.open(origin + '/', target);
    await browser.open(origin + '/', target);
    expect(Date.now() - start).toBeGreaterThanOrEqual(700);
});

it('loads the design of a named host without telling it who asks, and never its scripts', async () => {
    await browser.open(origin + '/', scope());
    await browser.open(origin + '/styled', scope());
    const blocked = await browser.observe();
    expect(outside).toEqual([]);
    const { host } = new URL(foreign);
    expect(blocked.outside).toEqual([
        { host, kind: 'style', loaded: false },
        { host, kind: 'script', loaded: false },
    ]);

    await browser.open(origin + '/styled', scope({ designHosts: [host] }));
    const styled = await browser.observe();
    expect(styled.outside).toEqual([
        { host, kind: 'style', loaded: true },
        { host, kind: 'script', loaded: false },
    ]);
    expect(outside.map(({ path }) => path)).toEqual(['/look.css']);
    const [seen] = outside;
    expect(seen?.headers.cookie).toBeUndefined();
    expect(seen?.headers.referer).toBeUndefined();
    expect(seen?.headers.origin).toBeUndefined();
});

function ask(url: string, type = 'stylesheet', method = 'GET'): Request {
    return { url: () => url, resourceType: () => type, method: () => method } as Request;
}
it('runs scripts of a named host, which gain no rights by that', async () => {
    const { host } = new URL(foreign);
    await browser.open(origin + '/styled', scope({ ...everything, scriptHosts: [host] }));
    const { actions, outside: files } = await browser.observe();
    expect(files?.map(({ kind, loaded }) => [kind, loaded])).toEqual([
        ['style', true],
        ['script', true],
    ]);
    expect(actions.map(({ name }) => name)).toContain('Made by a script');
    expect(await click('Made by a script', { withoutWrite: true })).toMatchObject({
        reason: 'write-needed',
    });
    expect(posts()).toEqual([]);
});

it('does not blame a link for what the next page sends while it loads', async () => {
    await browser.open(origin + '/', scope(everything));
    expect(await click('Visit', { effect: 'read' })).toEqual({ status: 'sent' });
    await browser.open(origin + '/', scope(everything));
    // A control with the right to change something does not pass it on to the next page.
    expect(await click('Leave', { effect: 'update' })).toEqual({ status: 'sent' });
    expect(posts()).toEqual(['POST /left']);
});

it('judges files of other hosts by fixed rules', () => {
    const target = scope({ origin: 'https://shop.test', designHosts: ['img.shop-files.test'] });
    const judge = (request: Request, signedIn = false) =>
        new OutsideFiles(target, signedIn, new Traffic()).judge(request);
    const known = 'https://fonts.googleapis.com/css2?family=A';
    expect(judge(ask(known))).toBe('load');
    expect(judge(ask('https://img.shop-files.test/a.png', 'image'))).toBe('load');
    expect(judge(ask('https://unknown.test/a.css'))).toBe('block');
    // Only hosts that the user named learn anything about pages behind a login.
    expect(judge(ask(known), true)).toBe('block');
    expect(judge(ask('https://img.shop-files.test/a.png', 'image'), true)).toBe('load');
    // Everything else stays with the ordinary rules, which refuse other hosts.
    expect(judge(ask(known, 'script'))).toBe('block');
    expect(judge(ask('https://img.shop-files.test/a.js', 'script'))).toBe('block');
    expect(judge(ask(known, 'xhr'))).toBeUndefined();
    expect(judge(ask(known, 'stylesheet', 'POST'))).toBeUndefined();
    expect(judge(ask('http://fonts.googleapis.com/css2'))).toBeUndefined();
    expect(judge(ask('https://shop.test/a.css'))).toBeUndefined();
});

it('shows which controls ask for a change before it lets them have one', async () => {
    await browser.open(origin + '/', scope(everything));
    expect(await click('Like', { withoutWrite: true })).toEqual({
        status: 'rejected',
        reason: 'write-needed',
    });
    expect(posts()).toEqual([]);
    expect(await click('Show size', { withoutWrite: true })).toEqual({ status: 'sent' });
    // What a page tells other services in the background is no change of this one.
    expect(await click('Measure', { withoutWrite: true })).toEqual({ status: 'sent' });
    expect(await click('Like', { effect: 'update' })).toEqual({ status: 'sent' });
    expect(posts()).toEqual(['POST /likes', 'POST /counts']);
    expect(outside).toEqual([]);
});

it.each<[boolean, readonly string[]]>([
    [true, ['/orders', '/order/add', '/payment', '/shop_payment', '/api/checkouts', '/결제']],
    [false, ['/likes', '/reorder', '/recorder', '/payroll', '/shop_view', '/borders']],
])('knows whether an address takes money: %s', (expected, paths) => {
    const wrong = paths.filter(
        (path) => paymentAddress('https://shop.test' + encodeURI(path)) !== expected
    );
    expect(wrong).toEqual([]);
});

it('takes a link without an address for the button that it is', async () => {
    await browser.open(origin + '/', scope(everything));
    const { actions } = await browser.observe();
    const link = actions.find(({ name }) => name === 'Save it');
    expect(link).toMatchObject({ role: 'link', kind: 'click' });
    expect(link).not.toHaveProperty('href');
    expect(await click('Save it', { withoutWrite: true })).toMatchObject({
        reason: 'write-needed',
    });
    expect(await click('Save it', { effect: 'update' })).toEqual({ status: 'sent' });
    expect(posts()).toEqual(['POST /saved']);
});

it('sends an order only with the consent of the user', async () => {
    await browser.open(origin + '/', scope(everything));
    expect(await click('Buy now', { effect: 'update' })).toEqual({
        status: 'unknown',
        reason: 'blocked-network',
    });
    expect(posts()).toEqual([]);
    expect(await click('Buy now', { effect: 'update', payment: true })).toEqual({ status: 'sent' });
    expect(posts()).toEqual(['POST /orders']);
});

it('sends nothing at all without the permission to change the service', async () => {
    await browser.open(origin + '/', scope());
    expect(await click('Like', { effect: 'ui' })).toEqual({
        status: 'unknown',
        reason: 'blocked-network',
    });
    expect(await click('Like', { effect: 'update' })).toMatchObject({ status: 'rejected' });
    expect(posts()).toEqual([]);
});

const scopes: readonly Partial<Scope>[] = [{}, everything];
const uncertain = { status: 'unknown', reason: 'blocked-network' };

it.each([
    ['Moved, then counted', '/pricing'],
    ['Counted, then moved', '/pricing'],
    ['Routed, then counted', '/app#/pricing'],
    ['Counted, then routed', '/app#/pricing'],
    ['Routed to a part, then counted', '/app#/pricing', '/app#/pricing'],
    ['Counted, then routed to a part', '/app#/pricing', '/app#/pricing'],
    ['Turned, then counted', '/app'],
    ['Counted, then turned', '/app'],
    ['Loaded, then counted', '/pricing/counted'],
    ['Counted, then loaded', '/pricing'],
])(
    'PAGE-ARRIVAL-01 records the page a counted link leads to: %s',
    async (name, address, from = '/app') => {
        for (const patch of scopes) {
            await browser.open(origin + from, scope(patch));
            expect(await click(name, { effect: 'read' })).toEqual({ status: 'sent' });
            const page = await browser.observe();
            expect(page).toMatchObject({ url: origin + address, headings: ['요금'] });
            expect(posts()).toEqual([]);
        }
    }
);

it.each(['Stay', 'Reviews'])(
    'PAGE-ARRIVAL-02 leaves the result open when a link stays on its page: %s',
    async (name) => {
        for (const patch of scopes) {
            await browser.open(origin + '/app', scope(patch));
            expect(await click(name, { effect: 'read' })).toEqual(uncertain);
            expect(posts()).toEqual([]);
        }
    }
);

it.each(['Leave the service', 'Open the service'])(
    'PAGE-ARRIVAL-03 leaves the result open when it stops the way to another service: %s',
    async (name) => {
        for (const patch of scopes) {
            await browser.open(origin + '/app', scope(patch));
            expect(await click(name, { effect: 'read' })).toEqual(uncertain);
            expect(outside).toEqual([]);
        }
    }
);

it('PAGE-ARRIVAL-04 leaves the result open when a button sends the request', async () => {
    await browser.open(origin + '/app', scope());
    expect(await click('Store', { effect: 'ui' })).toEqual(uncertain);
    expect(posts()).toEqual([]);
});

it('PAGE-ARRIVAL-05 records a page whose embedded video is refused', async () => {
    for (const patch of scopes) {
        await browser.open(origin + '/app', scope(patch));
        expect(await click('Embedding', { effect: 'read' })).toEqual({ status: 'sent' });
        expect(await browser.observe()).toMatchObject({ url: origin + '/pricing' });
        expect(outside).toEqual([]);
    }
});

it('PAGE-ARRIVAL-06 does not take a refused renewal for the end of the session', async () => {
    for (const patch of scopes) {
        await browser.open(origin + '/app', scope(patch));
        expect(await click('Renew', { effect: 'read' })).toEqual(uncertain);
        expect(posts()).toEqual([]);
    }
});
