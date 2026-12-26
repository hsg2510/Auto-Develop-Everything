import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import type { Scope } from '@ade/contracts';
import { PlaywrightAdapter } from './index.js';

const shell = '/assets/AuthShell-B_sRiOaODk.js';
const policy = '/assets/passwordPolicy-DzG0K30--q.js';
const moved = '/assets/login-moved.js';
let origin = '',
    foreign = '';
let body = '';
const requests: string[] = [];
const outside: string[] = [];
const start = `<h1>홈</h1><a href="/signup" onclick="event.preventDefault();history.pushState(null,'','/signup');
import('${shell}').catch(()=>{document.querySelector('h1').textContent='화면을 불러오지 못했어요'})">무료로 시작하기</a>`;
const scripts: Readonly<Record<string, string>> = {
    [shell]: `import { title } from '${policy}'; document.querySelector('h1').textContent = title;`,
    [policy]: `export const title = '회원가입';`,
};
const web = createServer((request, response) => {
    const path = request.url ?? '/';
    requests.push([request.method, path].join(' '));
    if (path === moved) response.writeHead(302, { location: '/logout' }).end();
    else if (/\.m?js(?:\?|$)/.test(path))
        response.writeHead(200, { 'content-type': 'text/javascript' }).end(scripts[path] ?? '');
    else if (path.endsWith('.css')) response.writeHead(200, { 'content-type': 'text/css' }).end();
    else response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body);
});
const other = createServer((request, response) => {
    outside.push(request.url ?? '');
    response.writeHead(200, { 'content-type': 'text/javascript' }).end();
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
});
afterEach(async () => {
    await browser.close();
});
const everything: Partial<Scope> = {
    liveChanges: true,
    allow: ['read', 'ui', 'unknown', 'create', 'update'],
};
const scopes: readonly Partial<Scope>[] = [{}, everything];
function scope(patch: Partial<Scope>): Scope {
    return {
        serviceId: 'files-' + randomUUID(),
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
/** Opens a page with this content and returns what reached the service besides the page. */
async function load(content: string, patch: Partial<Scope>): Promise<readonly string[]> {
    // The last script proves that the page had the time to ask for everything before it.
    body = `<h1>홈</h1>${content}<script src="/last.js"></script>`;
    requests.length = 0;
    outside.length = 0;
    await browser.open(origin + '/', scope(patch));
    await browser.observe();
    expect(requests).toContain('GET /last.js');
    return requests.filter((item) => !['GET /', 'GET /last.js'].includes(item));
}

it.each([
    ['import()', `<script>import('${shell}')</script>`, [shell, policy]],
    ['modulepreload', `<link rel="modulepreload" href="${policy}">`, [policy]],
    [
        'script',
        '<script src="/_next/static/chunks/app/login/page-3f9a.js?v=2"></script>',
        ['/_next/static/chunks/app/login/page-3f9a.js?v=2'],
    ],
    [
        'deployment',
        '<script src="/_next/static/chunks/login.js?dpl=dpl_8Kq2"></script>',
        ['/_next/static/chunks/login.js?dpl=dpl_8Kq2'],
    ],
    ['hash', '<script src="/js/password.js?3f9a1c2e"></script>', ['/js/password.js?3f9a1c2e']],
    ['module', '<script type="module" src="/assets/reset.mjs"></script>', ['/assets/reset.mjs']],
    ['stylesheet', '<link rel="stylesheet" href="/assets/login.css">', ['/assets/login.css']],
])('PAGE-FILES-01 loads the files of a page whatever their name: %s', async (_, content, paths) => {
    for (const patch of scopes)
        expect(await load(content, patch)).toEqual(paths.map((path) => 'GET ' + path));
});

it('PAGE-FILES-02 records a page that arrives in several scripts', async () => {
    for (const patch of scopes) {
        body = start;
        await browser.open(origin + '/', scope(patch));
        const { actions, revision } = await browser.observe();
        const link = actions.find(({ name }) => name === '무료로 시작하기');
        if (!link) throw new Error('Missing link');
        const sent = await browser.dispatch(link, {
            revision,
            attemptId: randomUUID(),
            candidateId: link.id,
            expiresAt: Date.now() + 5000,
            effect: 'read',
        });
        expect(sent).toEqual({ status: 'sent' });
        expect(await browser.observe()).toMatchObject({
            url: origin + '/signup',
            headings: ['회원가입'],
        });
    }
});

it.each([
    '<script src="/logout"></script>',
    '<script src="/auth/callback"></script>',
    '<script src="/account/delete"></script>',
    '<script src="/logout?next=/app.js"></script>',
    '<script src="/assets/app.js?action=logout"></script>',
    '<script src="/items/remove.js?id=3"></script>',
    '<script src="/items/remove.js?3"></script>',
    '<script src="/users/5/delete.js?callback=done"></script>',
    '<script src="/unsubscribe.js?v=2&email=a"></script>',
    '<script src="/assets/login.css"></script>',
    '<link rel="stylesheet" href="/logout">',
])('PAGE-FILES-03 refuses an address that may change something: %s', async (content) => {
    for (const patch of scopes) expect(await load(content, patch)).toEqual([]);
});

const target = '/account/delete.js';
it.each([
    `<script>fetch('${target}').catch(() => {})</script>`,
    `<script>fetch('${target}', { method: 'HEAD' }).catch(() => {})</script>`,
    `<script>fetch('${target}', { method: 'POST' }).catch(() => {})</script>`,
    `<img src="${target}">`,
    `<iframe src="${target}"></iframe>`,
])('PAGE-FILES-04 refuses other requests in spite of the ending: %s', async (content) => {
    for (const patch of scopes) expect(await load(content, patch)).toEqual([]);
});

it('PAGE-FILES-05 does not follow a script to another address', async () => {
    for (const patch of scopes)
        expect(await load(`<script src="${moved}"></script>`, patch)).toEqual(['GET ' + moved]);
});

it('PAGE-FILES-06 refuses the scripts of another service', async () => {
    for (const patch of scopes) {
        await load(`<script src="${foreign}/assets/login.js"></script>`, patch);
        expect(outside).toEqual([]);
    }
});
