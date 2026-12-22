import { contrast, toneAt, type Picture } from './picture.js';

/** Part of a picture that stands out from its surroundings, in pixels. */
export interface Region {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** Pixel farthest from the outline, so it is inside of rings and bent shapes as well. */
    readonly center: number;
    readonly size: number;
    readonly tone: string;
}
export interface Segments {
    readonly shapes: readonly Region[];
    readonly blank: Region | undefined;
}
// Smooth shading stays one shape. Edges of shapes are steeper than this.
const SMOOTH = 8;
const FAINT = 12;
const MIN_RADIUS = 4;
const THIN = 2;
const MIN_SIZE = 100;
export const MAX_SHAPES = 40;

type Joined = (a: number, b: number) => boolean;
interface Grid {
    readonly width: number;
    readonly height: number;
}

/** Gives connected pixels the same label, which is the index of one of them. */
function label({ width, height }: Grid, joined: Joined): Int32Array {
    const parents = new Int32Array(width * height).map((_value, index) => index);
    const root = (pixel: number): number => {
        let at = pixel;
        for (let up = parents[at] ?? at; up !== at; up = parents[at] ?? at) {
            parents[at] = parents[up] ?? up;
            at = up;
        }
        return at;
    };
    for (let i = 0; i < parents.length; i++) {
        if (i % width > 0 && joined(i, i - 1)) parents[root(i)] = root(i - 1);
        if (i >= width && joined(i, i - width)) parents[root(i)] = root(i - width);
    }
    return parents.map((_value, index) => root(index));
}
/** Steps to the nearest pixel with another label or to the edge of the picture. */
function depths(labels: Int32Array, { width, height }: Grid): Int32Array {
    const steps = new Int32Array(labels.length);
    const relax = (pixel: number, around: readonly number[]) => {
        const x = pixel % width;
        const y = Math.floor(pixel / width);
        const border = x === 0 || y === 0 || x === width - 1 || y === height - 1;
        let least = border ? 0 : (steps[pixel] ?? 0) - 1;
        for (const offset of around) {
            if (border) break;
            const same = labels[pixel + offset] === labels[pixel];
            const near = same ? (steps[pixel + offset] ?? 0) : 0;
            least = least < 0 ? near : Math.min(least, near);
        }
        steps[pixel] = least + 1;
    };
    const above = [-1, -width, -width - 1, -width + 1];
    const below = [1, width, width - 1, width + 1];
    for (let i = 0; i < labels.length; i++) relax(i, above);
    for (let i = labels.length - 1; i >= 0; i--) relax(i, below);
    return steps;
}
interface Extent {
    left: number;
    right: number;
    top: number;
    bottom: number;
    size: number;
    edge: number;
    center: number;
}
function extents(labels: Int32Array, steps: Int32Array, { width, height }: Grid) {
    const found = new Map<number, Extent>();
    for (const [i, own] of labels.entries()) {
        if (own < 0) continue;
        const x = i % width;
        const y = Math.floor(i / width);
        let item = found.get(own);
        if (!item) {
            item = { left: x, right: x, top: y, bottom: y, size: 0, edge: 0, center: i };
            found.set(own, item);
        }
        item.left = Math.min(item.left, x);
        item.right = Math.max(item.right, x);
        item.bottom = y;
        item.size++;
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) item.edge++;
        if ((steps[i] ?? 0) > (steps[item.center] ?? 0)) item.center = i;
    }
    return found;
}
/** Most frequent colour of one area, as a pixel that has it. */
function typical({ data }: Picture, labels: Int32Array, own: number) {
    const counts = new Map<number, { pixel: number; count: number }>();
    for (const [i, value] of labels.entries()) {
        if (value !== own) continue;
        const [r = 0, g = 0, b = 0] = data.subarray(i * 3, i * 3 + 3);
        const color = (r << 16) | (g << 8) | b;
        const known = counts.get(color);
        if (known) known.count++;
        else counts.set(color, { pixel: i, count: 1 });
    }
    let best = { pixel: 0, count: 0 };
    for (const item of counts.values()) if (item.count > best.count) best = item;
    return best.pixel;
}
function region(picture: Picture, extent: Extent): Region {
    const { left, right, top, bottom, center, size } = extent;
    const box = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
    return { ...box, center, size, tone: toneAt(picture, center) };
}
function within(inner: Region, outer: Region): boolean {
    return (
        inner.x >= outer.x &&
        inner.y >= outer.y &&
        inner.x + inner.width <= outer.x + outer.width &&
        inner.y + inner.height <= outer.y + outer.height
    );
}

/** Groups of pixels that are thick enough to be aimed at. */
function solid(
    picture: Picture,
    labels: Int32Array,
    radius = MIN_RADIUS
): ReadonlyMap<number, Extent> {
    const steps = depths(labels, picture);
    return new Map(
        [...extents(labels, steps, picture)].filter(
            ([, { size, center }]) => size >= MIN_SIZE && (steps[center] ?? 0) >= radius
        )
    );
}
function backdrop(areas: ReadonlyMap<number, Extent>): number | undefined {
    const [first] = [...areas].toSorted(([, a], [, b]) => b.edge - a.edge || b.size - a.size);
    return first?.[0];
}
/**
 * What belongs to no solid area although it differs from the background: steep shading, and
 * pale shapes that the smooth edge of their outline connects to it.
 */
function leftovers(
    picture: Picture,
    labels: Int32Array,
    known: ReadonlySet<number>,
    ground: number
): readonly Extent[] {
    const usual = typical(picture, labels, ground);
    const faint = labels.map((own, i) =>
        own === ground && contrast(picture, i, usual) > FAINT ? 1 : 0
    );
    const share = faint.reduce((sum, value) => sum + value, 0) / labels.length;
    // A shaded background has no usual colour to compare with.
    const flat = share < 0.3;
    const open = labels.map((own, i) => {
        if (own === ground) return flat ? (faint[i] ?? 0) : 0;
        return own < 0 || known.has(own) ? 0 : 1;
    });
    // Lines would tie everything they touch together, so only the thick parts are joined.
    const steps = depths(mark(picture, open), picture);
    const deep = open.map((value, i) => (value === 1 && (steps[i] ?? 0) > THIN ? 1 : 0));
    const cores = solid(picture, mark(picture, deep), MIN_RADIUS - THIN);
    return [...cores.values()].map((core) => grown(core, picture));
}
/** Labels the connected parts of a mask and gives everything else none. */
function mark(grid: Grid, mask: Int32Array): Int32Array {
    const joined = label(grid, (a, b) => mask[a] === 1 && mask[b] === 1);
    return joined.map((own, i) => (mask[i] === 1 ? own : -1));
}
function grown(extent: Extent, { width, height }: Grid): Extent {
    return {
        ...extent,
        left: Math.max(0, extent.left - THIN),
        top: Math.max(0, extent.top - THIN),
        right: Math.min(width - 1, extent.right + THIN),
        bottom: Math.min(height - 1, extent.bottom + THIN),
    };
}

/**
 * The background with its spot farthest from every shape. A shape that fades towards its edge
 * looks connected to the background, and a click there would not be one beside it.
 */
function emptiest(picture: Picture, free: Int32Array, shapes: readonly Region[], floor: Region) {
    const { width } = picture;
    for (const shape of shapes)
        for (let y = shape.y; y < shape.y + shape.height; y++)
            free.fill(0, y * width + shape.x, y * width + shape.x + shape.width);
    const labels = mark(picture, free);
    const steps = depths(labels, picture);
    const depth = ({ center }: Extent) => steps[center] ?? 0;
    const open = [...extents(labels, steps, picture).values()];
    const [best] = open.toSorted((a, b) => depth(b) - depth(a));
    return best && { ...floor, center: best.center, tone: toneAt(picture, best.center) };
}

/** Finds the shapes of a picture. Pixels that moved belong to none of them. */
export function segment(picture: Picture, moved?: Uint8Array): Segments {
    const still = (pixel: number) => moved?.[pixel] !== 1;
    const joined: Joined = (a, b) => still(a) && still(b) && contrast(picture, a, b) <= SMOOTH;
    const labels = label(picture, joined).map((own, i) => (still(i) ? own : -1));
    const areas = solid(picture, labels);
    const ground = backdrop(areas);
    if (ground === undefined) return { shapes: [], blank: undefined };
    const rest = leftovers(picture, labels, new Set(areas.keys()), ground);
    const whole = [...areas].filter(([own]) => own !== ground).map(([, e]) => region(picture, e));
    const loose = rest.map((e) => region(picture, e));
    // The shaded rim of a shape is part of it.
    const rims = loose.filter((rim) => whole.some((core) => within(core, rim)));
    const cores = whole.map((core) => {
        const rim = rims.find((item) => within(core, item) && item.size < core.size * 8);
        const { x, y, width, height } = rim ?? core;
        return { ...core, x, y, width, height };
    });
    const shapes = [...cores, ...loose.filter((item) => !rims.includes(item))]
        .filter((s) => s.width < picture.width * 0.9 || s.height < picture.height * 0.9)
        .toSorted((a, b) => b.size - a.size)
        .slice(0, MAX_SHAPES);
    const floor = areas.get(ground);
    const free = labels.map((own) => (own === ground ? 1 : 0));
    return { shapes, blank: floor && emptiest(picture, free, shapes, region(picture, floor)) };
}
