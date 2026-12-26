import type { Browser, Page } from 'playwright';
import type { Shot } from '@ade/ports';
import type { Binding } from './controls.js';
import { maskedScreenshot, type Frame } from './privacy.js';
import { inTurns } from './turns.js';

// A person can still read the text of a desktop page at this width.
const WIDTH = 800;
const HEIGHT = 4000;
const QUALITY = 0.5;

type Box = Omit<Shot['spots'][number], 'actionId'>;
interface Layout {
    readonly frame: Frame;
    readonly scroll: { readonly x: number; readonly y: number };
    readonly window: { readonly width: number; readonly height: number };
    readonly length: number;
}
async function measure(page: Page): Promise<Layout> {
    const now = await page.evaluate(() => ({
        x: scrollX,
        y: scrollY,
        width: innerWidth,
        height: innerHeight,
        length: Math.max(document.documentElement.scrollHeight, innerHeight),
    }));
    const { x, y, width, height, length } = now;
    const longest = Math.floor((HEIGHT * Math.max(width, WIDTH)) / WIDTH);
    // A person who has scrolled far down is looking at the end of what is kept.
    const top = Math.max(0, Math.ceil(y + height - longest));
    const frame = { x: 0, y: top, width, height: Math.min(length - top, longest) };
    return { frame, scroll: { x, y }, window: { width, height }, length };
}

/** The visible part of a box, or nothing when too little is left to point at. */
function cropped(box: Box, width: number, height: number): Box | undefined {
    const [left, top] = [Math.max(0, Math.round(box.x)), Math.max(0, Math.round(box.y))];
    const right = Math.min(width, Math.round(box.x + box.width));
    const bottom = Math.min(height, Math.round(box.y + box.height));
    if (right - left < 3 || bottom - top < 3) return;
    return { x: left, y: top, width: right - left, height: bottom - top };
}
/** Where the controls are, in units of the page. Several actions can share an element. */
async function boxes(bindings: Iterable<Binding>) {
    const found = [...bindings].flatMap(({ action, target, twins = [] }) =>
        [...twins, target].map((element) => ({ action, element }))
    );
    const elements = [...new Set(found.map(({ element }) => element))];
    const measured = await inTurns(elements, async (element) =>
        element.boundingBox({ timeout: 500 }).catch(() => null)
    );
    const known = new Map(elements.map((element, index) => [element, measured[index]]));
    return found.map(({ action, element }) => ({ action, box: known.get(element) }));
}
async function locate(bindings: Iterable<Binding>, layout: Layout, size: Size) {
    const { frame, scroll } = layout;
    const scale = size.width / frame.width;
    const measured = await boxes(bindings);
    return measured.flatMap(({ action, box }) => {
        if (!box) return [];
        // A drawn shape is only a part of its canvas.
        const area = action.visual?.area ?? { x: 0, y: 0, width: 1, height: 1 };
        const place = {
            x: (box.x + area.x * box.width + scroll.x - frame.x) * scale,
            y: (box.y + area.y * box.height + scroll.y - frame.y) * scale,
            width: area.width * box.width * scale,
            height: area.height * box.height * scale,
        };
        const spot = cropped(place, size.width, size.height);
        return spot ? [{ actionId: action.id, ...spot }] : [];
    });
}

export interface Size {
    readonly width: number;
    readonly height: number;
}
// Serialized by Playwright. Keep it free of host captures.
async function redraw({ data, width, height, quality }: Size & { data: string; quality: number }) {
    const bytes = Uint8Array.from(atob(data), (c) => c.codePointAt(0) ?? 0);
    const image = await createImageBitmap(new Blob([bytes]));
    const canvas = new OffscreenCanvas(width, height);
    const pen = canvas.getContext('2d');
    if (!pen) throw new Error('no canvas');
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(image, 0, 0, width, height);
    const small = await canvas.convertToBlob({ type: 'image/webp', quality });
    const letters = Array.from(new Uint8Array(await small.arrayBuffer()), (byte) =>
        String.fromCodePoint(byte)
    );
    return btoa(letters.join(''));
}
/** Shrinks a finished capture in an empty page, so nothing of the service runs meanwhile. */
export async function shrink(browser: Browser, data: Uint8Array, size: Size): Promise<Uint8Array> {
    const context = await browser.newContext({ offline: true });
    try {
        const page = await context.newPage();
        const input = { data: Buffer.from(data).toString('base64'), ...size, quality: QUALITY };
        return Buffer.from(await page.evaluate(redraw, input), 'base64');
    } finally {
        await context.close();
    }
}

export type Shrink = (data: Uint8Array, size: Size) => Promise<Uint8Array>;
/** Captures the whole screen without moving it and notes where its controls are. */
export async function photograph(
    page: Page,
    bindings: Iterable<Binding>,
    reduce: Shrink
): Promise<Shot | undefined> {
    const layout = await measure(page);
    const { frame, scroll, window, length } = layout;
    const width = Math.min(WIDTH, frame.width);
    const scale = width / frame.width;
    const size = { width, height: Math.round(frame.height * scale) };
    const spots = await locate(bindings, layout, size);
    const full = await maskedScreenshot(page, frame);
    if (!full) return;
    const view = {
        top: Math.min(size.height, Math.max(0, Math.round((scroll.y - frame.y) * scale))),
        height: Math.min(size.height, Math.round(window.height * scale)),
    };
    const whole = frame.y === 0 && frame.height >= length;
    const start = Math.round(frame.y * scale);
    const place = { ...size, ...(start === 0 ? {} : { start }), view, whole, spots };
    return { data: await reduce(full, size), ...place };
}
