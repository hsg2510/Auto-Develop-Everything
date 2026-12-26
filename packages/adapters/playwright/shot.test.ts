import { once } from 'node:events';
import { createServer } from 'node:http';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Scope } from '@ade/contracts';
import type { Shot } from '@ade/ports';
import { quit } from './chromium.js';
import { PlaywrightAdapter } from './index.js';

const style = `body{margin:0;background:#fff;position:relative}
header{position:fixed;top:0;left:0;width:100%;height:60px;background:#111}
.box{position:absolute;left:320px;width:400px;height:80px;border:0;background:#0000ff;color:#0000ff}
input,img{position:absolute;left:320px;width:400px;height:80px;border:0;background:#ff0000;color:#ff0000}`;
const pages: Readonly<Record<string, string>> = {
    '/short': `<button class="box" style="top:160px">Show</button>`,
    '/tall': `<div style="height:9000px"></div><header></header>
        <button class="box" style="top:3200px" onclick="this.style.background='#00ff00'">Reveal</button>
        <input aria-label="Note" value="kept to myself" style="top:4000px">
        <a class="box" style="top:8800px" href="/short">Below</a>`,
    '/drawer': `<div style="height:200px"></div><div style="position:absolute;left:-600px;top:20px">
        <button>Outside</button></div><button class="box" style="top:60px">Inside</button>`,
    '/twins': `<button class="box" style="top:80px">Same</button>
        <button class="box" style="top:400px">Same</button>`,
};
const web = createServer((request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    const body = pages[request.url ?? ''] ?? '';
    response.end(`<!doctype html><title>Shots</title><style>${style}</style>${body}`);
});
const adapter = new PlaywrightAdapter();
let origin = '';
let viewer: Browser;
let page: Page;
beforeAll(async () => {
    web.listen(0, '127.0.0.1');
    await once(web, 'listening');
    const address = web.address();
    if (address === null || typeof address === 'string') throw new Error('No port');
    origin = `http://127.0.0.1:${String(address.port)}`;
    viewer = await chromium.launch();
    page = await viewer.newPage();
});
afterAll(async () => {
    await adapter.close();
    await quit(viewer);
    web.close();
});

async function open(path: string) {
    const scope: Scope = {
        serviceId: 'shots',
        environment: 'sandbox',
        isolated: true,
        origin,
        role: 'guest',
        ai: false,
        screenshots: true,
        allow: ['read', 'ui'],
        policyVersion: 1,
    };
    await adapter.open(origin + path, scope);
    return adapter.observe();
}
async function take(): Promise<Shot> {
    const shot = await adapter.screenshot();
    if (!shot) throw new Error('No capture');
    return shot;
}
/** Decodes the stored file, so the test sees what a reader of the report sees. */
async function pixels(shot: Shot, points: readonly (readonly [number, number])[]) {
    return page.evaluate(
        async ({ data, points }) => {
            const bytes = Uint8Array.from(atob(data), (c) => c.codePointAt(0) ?? 0);
            const image = await createImageBitmap(new Blob([bytes]));
            const canvas = new OffscreenCanvas(image.width, image.height);
            const pen = canvas.getContext('2d');
            pen?.drawImage(image, 0, 0);
            const colors = points.map(([x, y]) => {
                const [r = 0, g = 0, b = 0] = pen?.getImageData(x, y, 1, 1).data ?? [];
                return [r, g, b].map((part) => (part > 200 ? 'f' : part > 90 ? '8' : '0')).join('');
            });
            return { width: image.width, height: image.height, colors };
        },
        { data: Buffer.from(shot.data).toString('base64'), points }
    );
}

it('stores a small picture of the whole screen and points at its controls', async () => {
    const { actions } = await open('/tall');
    const shot = await take();
    expect(Buffer.from(shot.data.subarray(8, 12)).toString()).toBe('WEBP');
    expect(shot).toMatchObject({ width: 800, height: 4000, view: { top: 0, height: 450 } });
    expect(shot.data.length).toBeLessThan(60_000);
    const reveal = actions.find(({ name }) => name === 'Reveal');
    const spot = shot.spots.find(({ actionId }) => actionId === reveal?.id);
    // 1280 px of the page become 800 px of the picture.
    expect(spot).toMatchObject({ x: 200, y: 2000, width: 250, height: 50 });
    const { width, height, colors } = await pixels(shot, [
        [325, 2025],
        [325, 1990],
        [325, 20],
        [325, 2525],
    ]);
    expect([width, height]).toEqual([800, 4000]);
    // The button, the page above it, the fixed bar at the top, and the covered field.
    expect(colors).toEqual(['00f', 'fff', '000', 'fff']);
});
it('says that a screen goes on and names no place for what is not in the picture', async () => {
    const { actions } = await open('/tall');
    const shot = await take();
    expect(shot.whole).toBe(false);
    const below = actions.find(({ name }) => name === 'Below');
    expect(below).toBeDefined();
    expect(shot.spots.some(({ actionId }) => actionId === below?.id)).toBe(false);
});
it('shows a scrolled screen as a whole and where the person was looking', async () => {
    const before = await open('/tall');
    const reveal = before.actions.find(({ name }) => name === 'Reveal');
    if (!reveal) throw new Error('No button');
    const permit = { attemptId: 'one', candidateId: reveal.id, effect: 'ui' } as const;
    const sent = { ...permit, revision: before.revision, expiresAt: Date.now() + 5000 };
    expect(await adapter.dispatch(reveal, sent)).toEqual({ status: 'sent' });
    const after = await adapter.observe();
    const shot = await take();
    expect(shot.view.top).toBeGreaterThan(1000);
    const spot = shot.spots.find(({ actionId }) => actionId === reveal.id);
    expect(spot).toMatchObject({ x: 200, y: 2000 });
    const { colors } = await pixels(shot, [[220, 2025]]);
    expect(colors).toEqual(['0f0']);
    // Taking a picture must not make the next click fail.
    const again = { ...permit, attemptId: 'two', revision: after.revision };
    const next = { ...again, expiresAt: Date.now() + 5000 };
    expect(await adapter.dispatch(reveal, next)).toEqual({ status: 'sent' });
});
it('points at every control of the same name', async () => {
    const { actions } = await open('/twins');
    const { spots } = await take();
    expect(actions).toMatchObject([{ name: 'Same', ambiguous: true }]);
    expect(spots.map(({ actionId, y }) => [actionId, y])).toEqual([
        [actions[0]?.id, 50],
        [actions[0]?.id, 250],
    ]);
});
it('keeps a short screen as it is and skips what lies beside it', async () => {
    const short = await open('/short');
    const shot = await take();
    expect(shot).toMatchObject({ width: 800, height: 450, whole: true });
    expect(shot.spots.map(({ actionId }) => actionId)).toEqual(short.actions.map(({ id }) => id));
    const drawer = await open('/drawer');
    const inside = drawer.actions.find(({ name }) => name === 'Inside');
    const { spots } = await take();
    const places = spots.map(({ actionId }) => actionId);
    expect(drawer.actions.map(({ name }) => name)).toContain('Outside');
    expect(places).toEqual([inside?.id]);
});
