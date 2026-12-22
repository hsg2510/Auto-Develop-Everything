import { setTimeout as delay } from 'node:timers/promises';
import type { Locator, Page } from 'playwright';
import type { Area, Surface, View } from '@ade/contracts';
import { z } from 'zod';
import type { Album, Shape, Sighting, SurfaceMemory } from './album.js';
import type { Binding } from './controls.js';
import { pageOf } from './live.js';
import { changes, decodePng, toneAt, type Picture } from './picture.js';
import { clean, digest } from './privacy.js';
import { segment, type Region } from './segment.js';
import { colorName, placeName } from './wording.js';

const MAX_SURFACES = 4;
const canvasSchema = z.object({
    index: z.number(),
    id: z.string(),
    name: z.string(),
    technique: z.enum(['2d', 'webgl', 'unknown']),
    left: z.number(),
    top: z.number(),
    width: z.number(),
    height: z.number(),
    /** Time in which a picture that changes by itself is sure to show it. */
    pace: z.number(),
    view: z.object({ width: z.number(), height: z.number(), scale: z.number() }),
});
type Canvas = z.infer<typeof canvasSchema>;

// Serialized by Playwright. Keep it free of host captures.
function describeCanvases(elements: Element[]) {
    const monitor = globalThis.window.__ade;
    const modal = document.querySelector(':modal');
    const labelOf = (el: Element) => {
        const ids = (el.getAttribute('aria-labelledby') ?? '').split(' ').filter(Boolean);
        const named = ids.map((id) => document.querySelector('#' + CSS.escape(id))?.textContent);
        const group = el.closest('figure,section,article,[aria-label]');
        const caption = group?.querySelector('figcaption,h2,h3,h4')?.textContent;
        const own = el.getAttribute('aria-label') ?? el.getAttribute('title');
        return own ?? (named.join(' ').trim() || (caption ?? el.id));
    };
    const slow = (monitor?.sample([]).tickers ?? []).filter((t) => t >= 100 && t <= 2000);
    const pace = Math.max(monitor?.animated === true ? 350 : 120, ...slow.map((t) => t * 1.15));
    const view = { width: innerWidth, height: innerHeight, scale: devicePixelRatio };
    return elements.flatMap((el, index) => {
        const visible = el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
        const { clientWidth: width, clientHeight: height, clientLeft: left, clientTop: top } = el;
        const covered = el.closest('[inert]') !== null || (modal !== null && !modal.contains(el));
        if (!visible || covered || width < 40 || height < 40) return [];
        const technique = monitor?.techniqueOf(el) ?? 'unknown';
        const box = { left, top, width, height };
        return [{ index, id: el.id, name: labelOf(el), technique, ...box, pace, view }];
    });
}
function uncovered(el: Element, points: readonly { x: number; y: number }[]) {
    const { left, top } = el.getBoundingClientRect();
    const root = el.getRootNode();
    const tree = root instanceof ShadowRoot ? root : document;
    return points.map(({ x, y }) => {
        const hit = tree.elementFromPoint(
            left + el.clientLeft + x * el.clientWidth,
            top + el.clientTop + y * el.clientHeight
        );
        // Out of sight does not mean covered. Playwright scrolls there and checks again.
        return hit === null || hit === el;
    });
}

function crop(picture: Picture, { left, top, width, height }: Canvas): Picture {
    if (left === 0 && top === 0 && width === picture.width && height === picture.height)
        return picture;
    const inner = {
        width: Math.min(width, picture.width - left),
        height: Math.min(height, picture.height - top),
    };
    const data = new Uint8Array(inner.width * inner.height * 3);
    for (let y = 0; y < inner.height; y++) {
        const from = ((y + top) * picture.width + left) * 3;
        data.set(picture.data.subarray(from, from + inner.width * 3), y * inner.width * 3);
    }
    return { ...inner, data };
}
async function shoot(target: Locator, canvas: Canvas): Promise<Picture> {
    const options = { scale: 'css', animations: 'allow', caret: 'initial', timeout: 2000 } as const;
    return crop(decodePng(await target.screenshot({ type: 'png', ...options })), canvas);
}
interface Take {
    readonly picture: Picture;
    readonly moved: Uint8Array | undefined;
}
/** Looks until the picture stands still. What never does moves by itself. */
async function watch(
    target: Locator,
    canvas: Canvas,
    memory: SurfaceMemory,
    brief: boolean
): Promise<Take> {
    if (brief && !memory.moving) return { picture: await shoot(target, canvas), moved: undefined };
    const pause = memory.seen && !memory.moving ? 100 : canvas.pace;
    const attempts = memory.moving ? 1 : 3;
    let picture = await shoot(target, canvas);
    let moved: Uint8Array | undefined;
    for (let i = 0; i < attempts; i++) {
        await delay(memory.moving ? 250 : pause);
        const next = await shoot(target, canvas);
        moved = changes(picture, next);
        picture = next;
        if (!moved) break;
    }
    return { picture, moved };
}

function round(value: number): number {
    return Math.round(value * 10_000) / 10_000;
}
function place(pixel: number, { width, height }: Picture) {
    const y = Math.floor(pixel / width);
    return { x: round(((pixel % width) + 0.5) / width), y: round((y + 0.5) / height) };
}
function sighting(region: Region, picture: Picture, kind: Sighting['kind']): Sighting {
    const { width, height } = picture;
    const area: Area = {
        x: round(region.x / width),
        y: round(region.y / height),
        width: round(region.width / width),
        height: round(region.height / height),
    };
    return { kind, area, point: place(region.center, picture), tone: region.tone };
}
function fingerprint({ width, height, data }: Picture): string {
    return digest([width, height, Buffer.from(data).toString('latin1')]);
}
function look({ picture, moved }: Take, memory: SurfaceMemory): readonly Shape[] {
    for (const [pixel, value] of (moved ?? new Uint8Array()).entries())
        if (value === 1) memory.disturb(place(pixel, picture));
    const { shapes, blank } = moved
        ? segment(picture, moved)
        : memory.segments(fingerprint(picture), () => segment(picture));
    const known = memory.recognize([
        ...shapes.map((shape) => sighting(shape, picture, 'shape')),
        ...(blank ? [sighting(blank, picture, 'blank')] : []),
    ]);
    const areas = known.flatMap(({ kind, area }) => (kind === 'shape' ? [area] : []));
    // The empty spot keeps its place. By now something may have been drawn there.
    return known.filter(
        ({ kind, point }) => kind === 'shape' || !areas.some((area) => holds(area, point))
    );
}
function holds({ x, y, width, height }: Area, point: Shape['point']): boolean {
    return point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;
}
/** Says whether the drawing is another one, without keeping it. */
function summarize({ picture }: Take, shapes: readonly Shape[], memory: SurfaceMemory): string {
    if (!memory.moving) return fingerprint(picture);
    const { width, height } = picture;
    const tones = shapes
        .filter((shape) => memory.steady(shape))
        .map(({ id, point: { x, y } }) => {
            const pixel = Math.floor(y * height) * width + Math.floor(x * width);
            return id + toneAt(picture, pixel);
        });
    return digest(tones.toSorted());
}
function bindShape(shape: Shape, surface: Surface, view: View, target: Locator): Binding {
    const { id, ...look } = shape;
    const { name } = surface;
    const spot = look.kind === 'blank' ? '빈 영역' : colorName(look.tone) + ' 도형';
    return {
        action: {
            id,
            kind: 'click',
            name: look.kind === 'blank' ? spot : spot + ' (' + placeName(look.area) + ')',
            role: 'graphic',
            context: 'canvas ' + name,
            disabled: false,
            ambiguous: false,
            sensitive: name.includes('[private]'),
            visual: { surface: surface.id, ...look, view },
        },
        target,
    };
}

export interface Attention {
    readonly album: Album;
    /** The page was just read. One picture is enough to see whether it is still the same. */
    readonly brief?: boolean;
}
export interface Drawings {
    readonly surfaces: readonly Surface[];
    readonly bindings: readonly Binding[];
}
async function read(page: Page, canvas: Canvas, { album, brief }: Attention): Promise<Drawings> {
    const target = page.locator('canvas').nth(canvas.index);
    const name = clean(canvas.name, 100) || 'canvas';
    const key = [pageOf(page.url()), canvas.id, name, canvas.index];
    const memory = album.of('c_' + digest(key));
    const take = await watch(target, canvas, memory, brief === true);
    const shapes = look(take, memory);
    const points = shapes.map(({ point }) => point);
    const open = await target.evaluate(uncovered, points, { timeout: 500 });
    const surface: Surface = {
        id: memory.id,
        name,
        technique: canvas.technique,
        picture: summarize(take, shapes, memory),
        moving: memory.moving,
    };
    const usable = shapes.filter((_shape, index) => open[index] === true);
    return {
        surfaces: [surface],
        bindings: usable.map((shape) => bindShape(shape, surface, canvas.view, target)),
    };
}

/** Shapes drawn on the canvases of a page. The pictures are dropped after they were measured. */
export async function readSurfaces(page: Page, attention: Attention): Promise<Drawings> {
    const found: unknown = await page.locator('canvas').evaluateAll(describeCanvases);
    const canvases = z.array(canvasSchema).parse(found).slice(0, MAX_SURFACES);
    const all: Drawings[] = [];
    for (const canvas of canvases) {
        // A canvas that disappears meanwhile, or is too large, is left out like before.
        const drawings = await read(page, canvas, attention).catch((): undefined => {
            return;
        });
        if (drawings) all.push(drawings);
    }
    return {
        surfaces: all.flatMap(({ surfaces }) => surfaces),
        bindings: all.flatMap(({ bindings }) => bindings),
    };
}
