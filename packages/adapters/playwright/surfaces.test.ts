import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import type { ActionSpec, Observation, Scope } from '@ade/contracts';
import { ChromiumProcess } from './chromium.js';
import { PlaywrightAdapter } from './index.js';
import { SessionVault } from './vault.js';

const pages: Record<string, string> = {
    '/plan': `<h1>Plan</h1><canvas id="c" width="400" height="300" aria-label="Floor plan"
style="border:3px solid #333"></canvas><p role="status" id="out">none</p><button>Help</button>
<div style="position:absolute;left:0;top:0"></div><script>
const g=c.getContext('2d');const rooms=[['Hall',30,30,120,80,'#c44'],['Vault',220,40,90,60,'#48c']];let on=-1;
function draw(){g.fillStyle='#f4f1ea';g.fillRect(0,0,400,300);
rooms.forEach(([n,x,y,w,h,f],i)=>{g.fillStyle=f;g.fillRect(x,y,w,h);if(i===on){g.lineWidth=4;g.strokeStyle='#111';g.strokeRect(x,y,w,h)}});
g.fillStyle='#5a5';g.beginPath();g.arc(100,220,35,0,7);g.fill()}draw();
c.onclick=(e)=>{on=rooms.findIndex(([n,x,y,w,h])=>e.offsetX>=x&&e.offsetX<x+w&&e.offsetY>=y&&e.offsetY<y+h);
out.textContent=on<0?'none':rooms[on][0];draw()}</script>`,
    '/drawn-only': `<h1>Map</h1><canvas id="c" width="300" height="200"></canvas><script>
const g=c.getContext('2d');let on=false;function draw(){g.fillStyle='#fff';g.fillRect(0,0,300,200);
g.fillStyle=on?'#e33':'#36c';g.fillRect(50,50,80,60)}draw();
c.onclick=(e)=>{if(e.offsetX>50&&e.offsetX<130&&e.offsetY>50&&e.offsetY<110){on=!on;draw()}}</script>`,
    '/gl': `<h1>Light</h1><canvas id="c" width="320" height="200" title="Lamps"></canvas>
<p role="status" id="out">off</p><script>
const g=c.getContext('webgl');let t=0,on=false;function box(x,y,w,h,r,a,b){g.scissor(x,y,w,h);g.clearColor(r,a,b,1);g.clear(16384)}
g.enable(g.SCISSOR_TEST);function draw(){t+=2;box(0,0,320,200,.07,.08,.12);
box(40,90,60,60,on?1:.4,on?.8:.3,.2);box(220,90,60,60,.2,.5,.9);box(t%300,10,24,24,.9,.9,.9);requestAnimationFrame(draw)}draw();
c.onclick=(e)=>{if(e.offsetX>=40&&e.offsetX<100&&e.offsetY>=50&&e.offsetY<110){on=!on;out.textContent=on?'on':'off'}}</script>`,
    '/covered': `<h1>Map</h1><div style="position:relative;width:300px"><canvas id="c" width="300" height="200"></canvas>
<div style="position:absolute;left:40px;top:40px;width:100px;height:80px;background:#a3c">Label</div></div><script>
const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,300,200);g.fillStyle='#36c';g.fillRect(200,60,60,60)</script>`,
    '/secret': `<h1>Map</h1><input type="password" aria-label="Pin"><canvas id="c" width="300" height="200"></canvas>
<a href="/plan">Plan</a><script>const g=c.getContext('2d');g.fillStyle='#36c';g.fillRect(50,50,80,60)</script>`,
};
const server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' }).end(pages[request.url ?? '']);
});
let scope: Scope;
const shared = { process: new ChromiumProcess(), vault: new SessionVault(tmpdir()) };
const browser = new PlaywrightAdapter(shared);
beforeAll(async () => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    scope = {
        serviceId: 'drawn',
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
    server.close();
});
async function look(path: string): Promise<Observation> {
    await browser.open(scope.origin + path, scope);
    return browser.observe();
}
function drawn({ actions }: Observation): readonly ActionSpec[] {
    return actions.filter(({ visual }) => visual?.kind === 'shape');
}
function shape(view: Observation, name: string): ActionSpec {
    const found = drawn(view).filter((action) => action.name.startsWith(name));
    expect(found).toHaveLength(1);
    return found[0]!;
}
async function use(view: Observation, action: ActionSpec): Promise<Observation> {
    const result = await browser.dispatch(action, {
        attemptId: randomUUID(),
        candidateId: action.id,
        revision: view.revision,
        expiresAt: Date.now() + 15_000,
        effect: 'unknown',
    });
    expect(result).toEqual({ status: 'sent' });
    return browser.observe();
}

it('finds what is drawn on a canvas and aims at it', async () => {
    const view = await look('/plan');
    expect(view.surfaces).toMatchObject([{ name: 'Floor plan', technique: '2d', moving: false }]);
    expect(drawn(view)).toHaveLength(3);
    // The canvas as a whole is no control of its own.
    expect(view.actions).toHaveLength(5);
    const hall = shape(view, '빨간 도형');
    expect(hall).toMatchObject({ kind: 'click', role: 'graphic', context: 'canvas Floor plan' });
    expect(hall.visual).toMatchObject({ view: { scale: 1 }, tone: '#cc4444' });
    expect(hall.visual?.area.x).toBeCloseTo(30 / 400, 3);
    expect(hall.visual?.area.width).toBeCloseTo(120 / 400, 3);
    const after = await use(view, hall);
    expect(after.summary).toContain('Hall');
    // Its highlight makes it neither another shape nor another control.
    expect(after.actions).toEqual(view.actions);
    expect(after.surfaces?.[0]?.picture).not.toBe(view.surfaces?.[0]?.picture);
    const blank = after.actions.find(({ visual }) => visual?.kind === 'blank')!;
    const cleared = await use(after, blank);
    expect(cleared.summary).toContain('none');
    expect(cleared.surfaces).toEqual(view.surfaces);
});
it('sees a result that is only drawn', async () => {
    const view = await look('/drawn-only');
    const after = await use(view, shape(view, '파란 도형'));
    expect(after).toMatchObject({ summary: view.summary, headings: view.headings });
    expect(after.surfaces?.[0]?.picture).not.toBe(view.surfaces?.[0]?.picture);
    expect(after.surfaces?.[0]?.name).toBe('c');
});
it('separates lamps of a WebGL scene from what passes by', async () => {
    const view = await look('/gl');
    expect(view.surfaces).toMatchObject([{ name: 'Lamps', technique: 'webgl', moving: true }]);
    expect(drawn(view)).toHaveLength(2);
    const lamp = drawn(view).find(({ visual }) => visual!.area.x < 0.3)!;
    const after = await use(view, lamp);
    expect(after.summary).toContain('on');
    expect(after.surfaces?.[0]?.picture).not.toBe(view.surfaces?.[0]?.picture);
    expect(drawn(after)).toEqual(drawn(view));
});
it('offers no shape that something else covers', async () => {
    const view = await look('/covered');
    expect(drawn(view).map(({ visual }) => visual!.area.x)).toEqual([expect.closeTo(200 / 300, 3)]);
});
it('takes no picture of a page that asks for a secret', async () => {
    const view = await look('/secret');
    expect(view.surfaces).toBeUndefined();
    expect(drawn(view)).toEqual([]);
});
