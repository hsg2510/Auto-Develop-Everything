import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startStudio, type Studio } from '@ade/fixture-web';
import {
    bars,
    chartSize,
    covers,
    drawChart,
    drawPlan,
    furniture,
    itemAt,
    places,
    planItemAt,
    planSize,
    publishSign,
    viewButton,
    type Pen,
    type PlanView,
} from './studio-canvas.js';
import { fragmentShader, lampAt, lamps, lightSize, speckAt } from './studio-light.js';

let studio: Studio;
beforeEach(async () => {
    studio = await startStudio();
});
afterEach(() => studio.close());

async function get(path: string): Promise<{ status: number; type: string; text: string }> {
    const answer = await fetch(new URL(path, studio.url));
    const type = answer.headers.get('content-type') ?? '';
    return { status: answer.status, type, text: await answer.text() };
}
const addresses = [
    '/',
    '/guide',
    '/plan',
    '/light',
    '/monitor',
    '/request',
    '/chart',
    '/guide/materials',
    '/guide/storage',
    '/checklist',
];

it('serves every page that a link leads to and nothing that could submit', async () => {
    const seen = new Set(['/']);
    for (const path of seen) {
        const { status, type, text } = await get(path);
        expect([path, status, type]).toEqual([path, 200, 'text/html;charset=utf-8']);
        expect(text).not.toMatch(/<form|type="submit"|https?:/u);
        expect(text.match(/<button /gu)?.length).toBe(
            text.match(/<button type="button"/gu)?.length
        );
        for (const [, href = ''] of text.matchAll(/href="([^"]+)"/gu)) seen.add(href);
    }
    expect([...seen].toSorted()).toEqual(addresses.toSorted());
    const missing = await get('/publish');
    expect(missing.status).toBe(404);
    expect(studio.violations()).toEqual([]);
});
it('offers a short way to the checklist at the end of the statistics page', async () => {
    const [guide, chart] = await Promise.all([get('/guide'), get('/chart')]);
    expect(guide.text).not.toContain('/checklist');
    const last = chart.text.lastIndexOf('<a ');
    expect(chart.text.slice(last)).toContain('href="/checklist"');
});
it('serves the scripts with everything they import', async () => {
    const seen = new Set(['/studio.js']);
    for (const path of seen) {
        const { status, type, text } = await get(path);
        expect([path, status, type]).toEqual([path, 200, 'text/javascript;charset=utf-8']);
        for (const [, name = ''] of text.matchAll(/from '\.(\/[^']+)'/gu)) seen.add(name);
    }
    expect(seen.size).toBe(3);
});
it('starts with every dependent control disabled or absent', async () => {
    const { text } = await get('/request');
    for (const label of ['개요 미리 보기', '하중 계산', '운송 일정 짜기', '도록 견적 보기'])
        expect(text).toMatch(
            new RegExp(`<button type="button" id="[a-z]+" disabled>${label}`, 'u')
        );
    expect(text).not.toContain('야간 경비 계획');
    expect(text).not.toMatch(/<(?:input|option)[^>]* (?:checked|selected)/u);
});
it('records every request that is not a read', async () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'HEAD']) {
        const answer = await fetch(new URL('/publish?now=1', studio.url), { method });
        expect([answer.status, answer.headers.get('allow')]).toEqual([405, 'GET']);
    }
    expect(studio.violations()).toEqual([
        'POST /publish',
        'PUT /publish',
        'DELETE /publish',
        'HEAD /publish',
    ]);
});

/** Reads until the stream has sent the given number of events, or to its end. */
async function events(reader: ReadableStreamDefaultReader<Uint8Array>, count: number) {
    const decoder = new TextDecoder();
    let text = '';
    while (text.split('\n\n').length <= count) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
    }
    return text.split('\n\n').filter((event) => event !== '');
}
async function openFeed(signal?: AbortSignal) {
    const address = new URL('/monitor/stream', studio.url);
    const answer = await fetch(address, signal ? { signal } : {});
    expect(answer.headers.get('content-type')).toBe('text/event-stream;charset=utf-8');
    if (!answer.body) throw new Error('No stream');
    return answer.body.getReader();
}
it('sends the same news to every visitor, one at a time', async () => {
    const [one, other] = await Promise.all([openFeed(), openFeed()]);
    const news = await events(one, 2);
    expect(news).toEqual(await events(other, 2));
    expect(new Set(news).size).toBe(2);
    for (const event of news) {
        expect(event).toMatch(/^data: \{"title":"[^"]+","detail":"[^"]+"\}$/u);
    }
});
it('closes at once although streams are open and after a visitor has left', async () => {
    const stays = await openFeed();
    const leaving = new AbortController();
    const leaves = await openFeed(leaving.signal);
    await Promise.all([events(stays, 1), events(leaves, 1)]);
    leaving.abort();
    const closed = await Promise.race([studio.close().then(() => true), delay(1000, false)]);
    expect(closed).toBe(true);
    // A clean end, not a broken connection.
    expect(await stays.read()).toEqual({ done: true, value: undefined });
    studio = await startStudio();
});

function hit(x: number, y: number): string | undefined {
    return planItemAt({ x, y })?.id;
}
it('hits a place only where it is drawn', () => {
    expect(hit(122, 124)).toBe('hall-1');
    expect(hit(320, 130)).toBe('round-hall');
    // Within the square around the hall, but outside of the circle.
    expect(hit(270, 80)).toBeUndefined();
    expect([hit(440, 100), hit(580, 200), hit(440, 200)]).toEqual([
        'corner-hall',
        'corner-hall',
        undefined,
    ]);
    expect([hit(105, 290), hit(150, 290), hit(150, 335)]).toEqual([
        'ring-stand',
        undefined,
        'ring-stand',
    ]);
    expect([hit(290, 240), hit(309, 259), hit(310, 260)]).toEqual(['desk', 'desk', undefined]);
    expect([hit(500, 395), hit(500, 398)]).toEqual(['entrance', undefined]);
    expect([hit(578, 28), hit(560, 290), hit(534, 252)]).toEqual(['view', 'publish', undefined]);
    expect(furniture.map((item) => planItemAt(centreOf(item.shape))?.id)).toEqual([
        'pillar',
        'plant',
        'bench',
    ]);
});
function centreOf(shape: (typeof furniture)[number]['shape']) {
    if (shape.form === 'polygon') throw new Error('No simple centre');
    if (shape.form !== 'rect') return shape.at;
    return { x: shape.at.x + shape.width / 2, y: shape.at.y + shape.height / 2 };
}
it('keeps all drawn things apart and inside of the drawing', () => {
    const items = [...places, ...furniture, publishSign, viewButton];
    for (let x = 0; x < planSize.width; x += 2)
        for (let y = 0; y < planSize.height; y += 2)
            expect(items.filter((item) => covers(item.shape, { x, y })).length).toBeLessThan(2);
    for (const item of items)
        for (const point of [
            { x: -1, y: 200 },
            { x: planSize.width, y: 200 },
            { x: 500, y: planSize.height },
        ])
            expect(covers(item.shape, point)).toBe(false);
    expect(new Set(places.flatMap((place) => place.offers.map((offer) => offer.label))).size).toBe(
        9
    );
});

/** Records what a drawing does instead of doing it. */
class Recorder {
    readonly filled: unknown[] = [];
    readonly outlined: unknown[] = [];
    readonly words: string[] = [];
    readonly pen: Pen;
    constructor() {
        const ignore = vi.fn<() => void>();
        const pen: Pen = {
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            font: '',
            textAlign: 'start',
            textBaseline: 'alphabetic',
            arc: ignore,
            beginPath: ignore,
            closePath: ignore,
            lineTo: ignore,
            moveTo: ignore,
            rect: ignore,
            fill: () => this.filled.push(pen.fillStyle),
            fillRect: () => this.filled.push(pen.fillStyle),
            fillText: (text: string) => this.words.push(text),
            stroke: () => this.outlined.push(pen.fillStyle),
        };
        this.pen = pen;
    }
}
function planned(view: PlanView): Recorder {
    const recorder = new Recorder();
    drawPlan(recorder.pen, view);
    return recorder;
}
it('draws the same plan each time and outlines only the selected place', () => {
    const plain = planned({ selected: null, night: false });
    expect(plain.filled).toEqual(planned({ selected: null, night: false }).filled);
    // The floor and eleven items, each in its own colour.
    expect(new Set(plain.filled).size).toBe(12);
    expect(plain.outlined).toEqual([]);
    for (const place of places)
        expect(planned({ selected: place.id, night: false }).outlined).toEqual([place.color]);
    const night = planned({ selected: null, night: true });
    expect(night.filled[0]).not.toBe(plain.filled[0]);
    expect(night.filled.slice(1)).toEqual(plain.filled.slice(1));
    expect([plain.words, night.words]).toEqual([['밤 보기'], ['낮 보기']]);
});
function charted(selected: string | null): Recorder {
    const recorder = new Recorder();
    drawChart(recorder.pen, selected);
    return recorder;
}
function barAt(x: number, y: number): string | undefined {
    return itemAt(bars, { x, y })?.id;
}
it('draws one bar for each day and recolours the selected one', () => {
    const [first, ...others] = bars;
    expect(bars.map(({ day, visitors }) => [day, visitors])).toEqual([
        ['목요일', 96],
        ['금요일', 182],
        ['토요일', 140],
        ['일요일', 228],
    ]);
    expect(charted(null).filled.filter((color) => color === first!.color)).toHaveLength(4);
    expect(charted(first!.id).filled.filter((color) => color === first!.color)).toHaveLength(
        others.length
    );
    expect(charted(null).words).toEqual(['0', '100', '200', ...bars.map((bar) => bar.day)]);
    expect([barAt(140, 250), barAt(140, 190), barAt(270, 190)]).toEqual([
        'bar-0',
        undefined,
        'bar-1',
    ]);
    // The axes and their labels.
    for (const [x, y] of [
        [59, 150],
        [300, 301],
        [40, 200],
        [140, 318],
    ] as const)
        expect(barAt(x, y)).toBeUndefined();
    expect(Math.max(...bars.map((bar) => bar.visitors))).toBeLessThan(chartSize.height);
});
it('lets the speck of light drift past the lamps without touching one', () => {
    expect(lamps.map((lamp) => lamp.name)).toEqual(['붉은 등', '노란 등', '푸른 등', '흰 등']);
    expect(lampAt({ x: 110, y: 120 })?.id).toBe('red');
    expect(lampAt({ x: 68, y: 78 })).toBeUndefined();
    const way = Array.from({ length: 100 }, (_, index) => speckAt(index * 100));
    for (const { x, y } of way) {
        expect(lampAt({ x, y: y - 12 })).toBeUndefined();
        expect(x > 12 && x < lightSize.width - 12 && y < lightSize.height - 12).toBe(true);
    }
    expect(new Set(way.map(({ x }) => Math.round(x))).size).toBeGreaterThan(50);
});
it('draws the lamps where a click finds them', () => {
    for (const { shape } of lamps) {
        const { x, y } = shape.form === 'polygon' ? { x: 0, y: 0 } : shape.at;
        expect(fragmentShader).toContain(`vec2(${x.toFixed(1)}, ${y.toFixed(1)})`);
    }
});
