import type { CheckFault, SeeQuery } from '@ade/contracts';
import type { InspectingBrowserPort } from '@ade/ports';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QaBrowserRuntime } from './index.js';
import { Site } from './testing/site.js';
import { account, click, done, unique } from './testing/visits.js';

const TOKEN = 'one-time-Zx81-value';
const site = new Site();
const other = new Site();
const runtime = new QaBrowserRuntime({
    accounts: { read: () => account },
    reachable: (url) =>
        url.pathname === '/api/private' ? Promise.reject(new Error('no')) : Promise.resolve(),
});
const opened: InspectingBrowserPort[] = [];
async function open(path: string, fault?: CheckFault, entry = '/') {
    const browser = runtime.browser();
    opened.push(browser);
    const visit = { entry: site.origin + entry, path, role: 'member', unique };
    expect(await browser.open(visit, fault)).toEqual(done);
    return browser;
}
function query(patch: Partial<SeeQuery>): SeeQuery {
    return { atLeast: 1, ...patch };
}

const plan = { slots: [{ start: '09:30', open: true }], note: 'morning' };
/** Signs in with the hash of its first address, as a console on this computer does. */
const flow = `<h1>흐름</h1><section aria-label="예약 설정">
<label>시작 시간 <input type="time" name="start"></label><button>저장</button>
<label><input type="checkbox" checked> 반복</label>
<label>요일 <select><option value="1">월요일</option><option value="2" selected>화요일</option></select></label>
<input type="password" aria-label="암호" value="hunter22"></section>
<p class="line"><b>매일</b> <span id="at"></span>에 <i>시작</i></p><p class="line" hidden>숨은 문장</p>
<script>
const token = sessionStorage.token;
fetch('/api/plan', { headers: { Authorization: 'Bearer ' + token } }).then((answer) => answer.json()).then((plan) => {
    document.querySelector('[name=start]').value = plan.slots[0].start;
    document.querySelector('#at').textContent = plan.slots[0].start;
    document.querySelector('button').disabled = !plan.slots[0].open;
});
</script>`;
const entries: string[] = [];

beforeAll(async () => {
    await Promise.all([site.start(), other.start()]);
    site.page(
        '/',
        `<h1>Home</h1><script>const given = new URLSearchParams(location.hash.slice(1)).get('token');
        if (given) sessionStorage.token = given; history.replaceState(null, '', '/');</script>`
    );
    site.page('/flow', flow);
    site.answer('/api/plan', (request, response) => {
        entries.push(request.headers.authorization ?? 'nobody');
        const known = request.headers.authorization === 'Bearer ' + TOKEN;
        response.writeHead(known ? 200 : 401, { 'content-type': 'application/json' });
        response.end(JSON.stringify(known ? { ...plan, echo: TOKEN } : { error: 'sign in' }));
    });
    site.answer('/api/moved', (_request, response) => {
        response.writeHead(302, { location: other.origin + '/secret' }).end();
    });
    site.answer('/api/text', (_request, response) => response.end('plain'));
});
afterAll(async () => {
    await Promise.all(opened.map((browser) => browser.close()));
    await runtime.close();
    await Promise.all([site.stop(), other.stop()]);
});
const signedIn = (fault?: CheckFault) => open('/flow', fault, '/#token=' + TOKEN);

describe.concurrent('an inspecting visit', () => {
    it('QA-AGENT-15 tells the state that the document holds now', async () => {
        const browser = await signedIn();
        const of = async (patch: Partial<SeeQuery>) => {
            const [first] = await browser.see(query(patch));
            return first;
        };
        expect(await of({ css: 'input[type=time]' })).toMatchObject({ value: '09:30' });
        expect(await of({ label: '시작 시간' })).toMatchObject({ tag: 'input', type: 'time' });
        expect(await of({ role: 'button', name: '저장' })).toMatchObject({ disabled: false });
        expect(await of({ role: 'checkbox' })).toMatchObject({ checked: true });
        expect(await of({ css: 'select' })).toMatchObject({ value: '2', option: '화요일' });
        // The label stands around the list, so that its choices are part of its text.
        expect(await of({ label: '요일' })).toMatchObject({ tag: 'select', option: '화요일' });
        const lines = await browser.see(query({ css: '.line' }));
        expect(lines.map(({ text }) => text)).toEqual(['매일 09:30에 시작']);
        const area = '[aria-label="예약 설정"]';
        expect(await browser.see(query({ css: 'button', within: area }))).toHaveLength(1);
        expect(await browser.see(query({ css: 'nav', atLeast: 0 }))).toEqual([]);
        await expect(browser.see(query({ css: 'li[' }))).rejects.toThrow(/^invalid-selector$/u);
    });
    it('QA-AGENT-15 hides what a person sees as dots', async () => {
        const browser = await signedIn();
        const seen = await browser.see(query({ css: 'input' }));
        expect(JSON.stringify(seen)).not.toContain('hunter22');
        expect(seen.at(-1)).toMatchObject({ value: '[secret]' });
    });
    it('QA-AGENT-15 sees a control that has become unusable', async () => {
        const browser = await signedIn({
            kind: 'data',
            name: 'closed',
            breaks: 'FLOW-01',
            path: '/api/plan',
            edits: [{ at: ['slots', 0, 'open'], set: false }],
        });
        expect(await browser.see(query({ css: 'button' }))).toMatchObject([{ disabled: true }]);
    });

    it('QA-AGENT-16 reads the data with the rights of the page and past its fault', async () => {
        const browser = await signedIn({
            kind: 'data',
            name: 'late',
            breaks: 'FLOW-01',
            path: '/api/plan',
            edits: [{ at: ['slots', '*', 'start'], set: '11:00' }],
        });
        expect(await browser.see(query({ css: 'input[type=time]' }))).toMatchObject([
            { value: '11:00' },
        ]);
        expect(await browser.data('/api/plan')).toMatchObject({ status: 200, body: plan });
        expect(browser.disturbed).toBe(1);
        expect(await browser.data('/api/text')).toEqual({ status: 200, body: 'plain' });
        expect(await browser.data('/api/none')).toMatchObject({ status: 404 });
    });
    it('QA-AGENT-16 follows no answer to another service', async () => {
        const browser = await signedIn();
        await expect(browser.data(other.origin + '/secret')).rejects.toThrow('foreign-address');
        await expect(browser.data('/api/private')).rejects.toThrow('foreign-address');
        expect(await browser.data('/api/moved')).toMatchObject({ status: 302 });
        expect(other.requests).toEqual([]);
    });

    it('QA-AGENT-17 uses the hash of the entry once and shows it to nobody', async () => {
        const browser = await signedIn();
        const page = await browser.read();
        expect(page.path).toBe('/flow');
        const all = [page, await browser.see(query({ css: '*' })), await browser.data('/api/plan')];
        expect(JSON.stringify(all)).not.toContain(TOKEN);
        expect(entries).toContain('Bearer ' + TOKEN);
        expect(site.requests.join(' ')).not.toContain(TOKEN);
    });

    it.each([
        ['text', '#at', { to: 'text', text: '10:00' }, { text: '10:00' }],
        ['value', '[type=time]', { to: 'value', value: '10:00' }, { value: '10:00' }],
        ['checked', '[type=checkbox]', { to: 'checked', checked: false }, { checked: false }],
        ['disabled', 'button', { to: 'disabled', disabled: true }, { disabled: true }],
        ['removed', 'h1', { to: 'removed' }, undefined],
    ] as const)('QA-AGENT-05 changes the %s of a page', async (name, css, change, expected) => {
        const browser = await signedIn({ kind: 'page', name, breaks: 'FLOW-01', css, change });
        const [seen] = await browser.see(query({ css }));
        if (expected === undefined) expect(seen).toBeUndefined();
        else expect(seen).toMatchObject(expected);
        expect(browser.disturbed).toBeGreaterThan(0);
    });
    it('QA-AGENT-05 admits that a fault has changed nothing', async () => {
        const browser = await signedIn({
            kind: 'page',
            name: 'none',
            breaks: 'FLOW-01',
            css: '.missing',
            change: { to: 'removed' },
        });
        await browser.see(query({ css: 'h1' }));
        expect(browser.disturbed).toBe(0);
    });
    it('QA-AGENT-23 changes nothing in a visit without a fault', async () => {
        const browser = await signedIn();
        expect(await browser.act(click('button', '저장'))).toEqual(done);
        expect(browser.disturbed).toBe(0);
    });
});
