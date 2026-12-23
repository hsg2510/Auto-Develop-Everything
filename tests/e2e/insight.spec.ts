import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { createAgent } from '@ade/bootstrap';
import { reportSchema } from '@ade/contracts';

/** A small booking desk that never saves anything. It exists only for this test. */
const pages: Readonly<Record<string, string>> = {
    '/': `<h1>Harbour desk</h1><p role="timer" aria-label="Harbour time" id="now"></p>
<nav><a href="/berths">Berths</a> <a href="/guide">Guide</a> <a href="/booking">Booking</a></nav>
<script>const show=()=>{now.textContent=new Date().toISOString().slice(11,23)};show();setInterval(show,90)</script>`,
    '/guide': '<h1>Guide</h1><a href="/">Back</a> <a href="/booking">Go to booking</a>',
    '/berths': `<h1>Berths</h1><a href="/">Back</a>
<canvas id="map" width="400" height="240" aria-label="Berth map"></canvas><p id="chosen"></p>
<script>const c=map.getContext('2d');let on=false;
const draw=()=>{c.fillStyle='#f4f1ea';c.fillRect(0,0,400,240);c.fillStyle=on?'#1d4e89':'#7fb2e5';
c.fillRect(40,60,100,90);c.fillStyle='#d9a441';c.beginPath();c.arc(300,120,34,0,7);c.fill()};draw();
map.addEventListener('click',e=>{const r=map.getBoundingClientRect(),x=e.clientX-r.x,y=e.clientY-r.y;
if(x>40&&x<140&&y>60&&y<150){on=!on;draw();chosen.textContent=on?'Berth 4 is chosen':''}})</script>`,
    '/booking': `<h1>New booking</h1><a href="/">Back</a>
<form aria-label="New booking"><label>Length <select id="size"><option value="">Choose</option><option>Short</option><option>Long</option></select></label>
<label><input type="checkbox" id="rules"> I read the rules</label></form>
<button id="quote" type="button" disabled>Show the price</button><p id="price"></p>
<script>const check=()=>{quote.disabled=!(size.value==='Long'&&rules.checked)};
for(const e of [size,rules])e.addEventListener('change',check);
quote.addEventListener('click',()=>{price.textContent='The price is 40'})</script>`,
};
async function serve(): Promise<{ url: string; close: () => Promise<void> }> {
    const server = createServer((request, response) => {
        const body = pages[request.url ?? ''];
        response.writeHead(body === undefined ? 404 : 200, { 'content-type': 'text/html' });
        const style = '<style>body{font:16px Georgia;color:#1f2933}h1{font-size:30px}</style>';
        response.end('<!doctype html><html lang="en">' + style + (body ?? ''));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return {
        url: 'http://127.0.0.1:' + String(port) + '/',
        close: () =>
            new Promise((resolve) => {
                server.close(() => {
                    resolve();
                });
                server.closeAllConnections();
            }),
    };
}

test('drawn shapes, live regions, conditions and routes come with their proof', async ({
    page,
}) => {
    const site = await serve();
    const root = await mkdtemp(path.join(tmpdir(), 'ade-insight-'));
    const agent = createAgent({ root });
    try {
        const result = await agent.explore({
            url: site.url,
            profile: 'deep',
            maxActions: 200,
            allowLocal: true,
            environment: 'sandbox',
            isolated: true,
            allow: ['read', 'ui', 'input', 'unknown', 'update'],
        });
        const file = (name: string) => result.files.find((item) => item.endsWith(name)) ?? '';
        const view = reportSchema.parse(
            JSON.parse(await readFile(file('feature-map.json'), 'utf8'))
        );
        const { insight } = view;
        if (!insight) throw new Error('No insight');
        const { visuals, live, conditions, designs, routes } = insight;
        // Nothing is left to try. The button stays held on the screens that disable it.
        expect(result.stopReason).toBe('Waiting');

        const shapes = visuals.filter(({ kind }) => kind === 'shape');
        expect(shapes.map(({ status }) => status).toSorted()).toEqual(['Confirmed', 'Inert']);
        const berth = shapes.find(({ status }) => status === 'Confirmed');
        expect(berth?.area.x).toBeCloseTo(0.1, 1);
        expect(berth?.attemptIds.length).toBeGreaterThan(0);
        // The clicks that proved it were made before it was a feature. The report joins them.
        const drawn = view.features.find(({ actionIds }) => actionIds.includes(berth!.actionId));
        const proofs = view.attempts.filter(({ id }) => berth!.attemptIds.includes(id));
        expect(proofs.map(({ featureId }) => featureId)).toEqual(proofs.map(() => drawn!.id));

        expect(live).toMatchObject([{ source: 'timer', change: 'replace', template: '/' }]);

        const rule = conditions.find(({ name }) => name === 'Show the price');
        expect(rule).toMatchObject({
            status: 'Supported',
            reproduced: true,
            otherwise: 'disabled',
        });
        expect(rule?.factors.map(({ kind, value }) => [kind, value]).toSorted()).toEqual([
            ['checked', null],
            ['selected', 'Long'],
        ]);

        expect(designs).toHaveLength(1);
        expect(designs[0]?.typography.map(({ value }) => value.size)).toEqual(
            expect.arrayContaining([16, 30])
        );
        const price = view.features.find(({ name }) => name === 'Show the price');
        const route = routes.find(({ featureId }) => featureId === price?.id);
        expect(route?.steps.map(({ name }) => name).toSorted()).toEqual([
            'Booking',
            'I read the rules',
            'Length: Long',
            'Show the price',
        ]);

        await page.goto(pathToFileURL(file('index.html')).href);
        await page.locator('[data-tab=records]').click();
        await page.locator('[data-tab=insight]').click();
        await expect(page.locator('article')).toContainText('Show the price');
    } finally {
        agent.close();
        await site.close();
        await rm(root, { recursive: true, force: true });
    }
});
