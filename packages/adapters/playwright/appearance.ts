import type { Page } from 'playwright';
import { z } from 'zod';
import { appearanceSchema, type Appearance } from '@ade/contracts';
import { clean } from './privacy.js';

const MOST = 40;
const MAX_ELEMENTS = 3000;
const collectedSchema = z.object({
    styles: z.array(z.object({ group: z.string(), value: z.unknown() })),
    language: z.string(),
    view: z.unknown(),
});
type Style = z.infer<typeof collectedSchema>['styles'][number];

/**
 * Runs inside the page, so it must not refer to anything outside of the class. It reads computed
 * styles only. Texts are merely looked at to see whether there are any.
 */
class StyleReader {
    readonly #styles: Style[] = [];
    readonly #colors = new Map<string, string>();
    readonly #pixel = document.createElement('canvas').getContext('2d');

    read(limit: number) {
        const visible = [...document.querySelectorAll('body, body *')]
            .filter((el) => !(el instanceof SVGElement) && el.checkVisibility())
            .slice(0, limit);
        // What the root paints covers the whole page, although no element shows it.
        this.#surface(getComputedStyle(document.documentElement));
        for (const el of visible) {
            const css = getComputedStyle(el);
            this.#text(el, css);
            this.#surface(css);
            this.#measures(css);
            this.#motions(css);
        }
        return {
            styles: this.#styles,
            language: document.documentElement.lang || navigator.language,
            view: { width: innerWidth, height: innerHeight, scale: devicePixelRatio },
        };
    }
    #add(group: string, value: unknown): void {
        this.#styles.push({ group, value });
    }
    /** As #rrggbb, or empty when nothing is painted. The canvas understands every notation. */
    #hex(color: string): string {
        const known = this.#colors.get(color);
        if (known !== undefined || !this.#pixel) return known ?? '';
        this.#pixel.clearRect(0, 0, 1, 1);
        this.#pixel.fillStyle = color;
        this.#pixel.fillRect(0, 0, 1, 1);
        const [r = 0, g = 0, b = 0, opacity = 0] = this.#pixel.getImageData(0, 0, 1, 1).data;
        const channels = [r, g, b].map((part) => part.toString(16).padStart(2, '0'));
        const result = opacity < 13 ? '' : '#' + channels.join('');
        this.#colors.set(color, result);
        return result;
    }
    #role(el: Element): string {
        if (el.closest('h1,h2,h3,h4,h5,h6,[role=heading]')) return 'heading';
        const control = 'a,button,input,select,textarea,summary,[role=button],[role=tab]';
        if (el.closest(control)) return 'control';
        return el.closest('label,th,legend,figcaption,small,dt') ? 'label' : 'body';
    }
    #text(el: Element, css: CSSStyleDeclaration): void {
        const own = [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
        const speaks = own.some((node) => (node.textContent ?? '').trim() !== '');
        const color = this.#hex(css.color);
        if (color === '' || (!speaks && !el.matches('input,select,textarea'))) return;
        const lineHeight = Number.parseFloat(css.lineHeight);
        this.#add('typography', {
            role: this.#role(el),
            family: (css.fontFamily.split(',')[0] ?? '').replaceAll(/["']/g, '').trim(),
            size: Number.parseFloat(css.fontSize),
            weight: Number(css.fontWeight),
            lineHeight: Number.isNaN(lineHeight) ? null : lineHeight,
            color,
        });
        this.#add('colors', { paints: 'text', color });
    }
    #surface(css: CSSStyleDeclaration): void {
        const background = this.#hex(css.backgroundColor);
        if (background !== '') this.#add('colors', { paints: 'background', color: background });
        const border =
            Number.parseFloat(css.borderTopWidth) > 0 ? this.#hex(css.borderTopColor) : '';
        if (border !== '') this.#add('colors', { paints: 'border', color: border });
    }
    #measures(css: CSSStyleDeclaration): void {
        const { paddingTop, paddingLeft, marginBottom, rowGap, columnGap } = css;
        const sides = [paddingTop, paddingLeft, marginBottom, rowGap, columnGap];
        for (const value of new Set(sides.map((side) => Number.parseFloat(side))))
            if (value > 0) this.#add('spacing', value);
        const radius = css.borderTopLeftRadius;
        const rounded = radius.endsWith('px') ? Number.parseFloat(radius) : 0;
        if (rounded > 0) this.#add('radii', rounded);
    }
    #motions({ transitionProperty, transitionDuration }: CSSStyleDeclaration): void {
        const times = transitionDuration.split(', ').map((time) => Number.parseFloat(time) * 1000);
        for (const [index, name] of transitionProperty.split(', ').entries()) {
            const time = times[index % times.length] ?? 0;
            if (time > 0) this.#add('motions', name + ' ' + String(Math.round(time)) + 'ms');
        }
    }
}
const script = '(new (' + StyleReader.toString() + ')()).read(' + String(MAX_ELEMENTS) + ')';

function tally(styles: readonly Style[], group: string) {
    const uses = new Map<string, { value: unknown; uses: number }>();
    for (const { value } of styles.filter((style) => style.group === group)) {
        const key = JSON.stringify(value);
        const known = uses.get(key);
        if (known) known.uses++;
        else uses.set(key, { value, uses: 1 });
    }
    return [...uses.values()].toSorted((a, b) => b.uses - a.uses).slice(0, MOST);
}
/** Which styles the visible elements use, and how often. */
export async function readAppearance(page: Page): Promise<Appearance | undefined> {
    const { styles, language, view } = collectedSchema.parse(await page.evaluate(script));
    return appearanceSchema.safeParse({
        view,
        language: clean(language, 40),
        typography: tally(styles, 'typography'),
        colors: tally(styles, 'colors'),
        spacing: tally(styles, 'spacing'),
        radii: tally(styles, 'radii'),
        motions: tally(styles, 'motions'),
    }).data;
}
