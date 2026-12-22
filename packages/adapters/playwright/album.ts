import type { Area, Visual } from '@ade/contracts';
import { digest } from './privacy.js';
import type { Segments } from './segment.js';

/** A drawn shape as it looked when the run first saw it. */
export interface Shape {
    readonly id: string;
    readonly kind: Visual['kind'];
    readonly area: Area;
    readonly point: Visual['point'];
    readonly tone: string;
}
export type Sighting = Omit<Shape, 'id'>;
const CELLS = 48;
const MAX_KNOWN = 60;
const MAX_PICTURES = 40;

function overlap(a: Area, b: Area): number {
    const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    const shared = Math.max(0, width) * Math.max(0, height);
    return shared / (a.width * a.height + b.width * b.height - shared);
}
function cellOf({ x, y }: Visual['point']): number {
    return Math.min(CELLS - 1, Math.floor(y * CELLS)) * CELLS + Math.floor(x * (CELLS - 1e-9));
}

/** What a run knows about one canvas, so that a highlighted shape stays the same shape. */
export class SurfaceMemory {
    readonly #shapes: Shape[] = [];
    readonly #restless = new Set<number>();
    readonly #segments = new Map<string, Segments>();
    #visits = 0;
    constructor(readonly id: string) {}
    get seen(): boolean {
        return this.#visits > 0;
    }
    get moving(): boolean {
        return this.#restless.size > 0;
    }
    /** Shapes of a picture. The same picture comes up again and again, and measuring it is slow. */
    segments(picture: string, measure: () => Segments): Segments {
        const known = this.#segments.get(picture) ?? measure();
        const [oldest] = this.#segments.keys();
        if (oldest !== undefined && this.#segments.size >= MAX_PICTURES)
            this.#segments.delete(oldest);
        this.#segments.set(picture, known);
        return known;
    }
    /** Remembers where the picture changes by itself. */
    disturb({ x, y }: Visual['point']): void {
        this.#restless.add(cellOf({ x, y }));
    }
    #unsettled({ x, y, width, height }: Area): number {
        if (!this.moving) return 0;
        let [all, restless] = [0, 0];
        for (let row = Math.floor(y * CELLS); row <= (y + height) * CELLS; row++)
            for (let column = Math.floor(x * CELLS); column <= (x + width) * CELLS; column++) {
                all++;
                if (this.#restless.has(row * CELLS + column)) restless++;
            }
        return restless / all;
    }
    /** Shapes of the current picture under their first description. */
    recognize(sightings: readonly Sighting[]): readonly Shape[] {
        this.#visits++;
        const present = new Set<Shape>();
        for (const sighting of sightings) {
            const known = this.#closest(sighting);
            const usable = known ?? this.#add(sighting);
            if (usable) present.add(usable);
        }
        // Something may be passing in front of a shape right now.
        for (const shape of this.#shapes)
            if (shape.kind === 'shape' && this.#unsettled(shape.area) > 0) present.add(shape);
        return [...present];
    }
    #closest({ kind, area }: Sighting): Shape | undefined {
        if (kind === 'blank') return this.#shapes.find((shape) => shape.kind === 'blank');
        let best: { shape: Shape; share: number } | undefined;
        for (const shape of this.#shapes) {
            const share = shape.kind === kind ? overlap(shape.area, area) : 0;
            if (share >= 0.5 && share > (best?.share ?? 0)) best = { shape, share };
        }
        return best?.shape;
    }
    #add(sighting: Sighting): Shape | undefined {
        const { kind, area } = sighting;
        if (this.#shapes.length >= MAX_KNOWN) return;
        if (kind === 'shape' && this.#unsettled(area) > 0.2) return;
        const place = [area.x, area.y, area.width, area.height].map((v) => Math.round(v * 50));
        const id = 'v_' + digest([this.id, kind, ...(kind === 'blank' ? [] : place)]);
        if (this.#shapes.some((shape) => shape.id === id)) return;
        const shape = { ...sighting, id };
        this.#shapes.push(shape);
        return shape;
    }
    /** Whether the picture at this point says something about the state of the page. */
    steady({ point }: Shape): boolean {
        return !this.#restless.has(cellOf(point));
    }
}
/** Everything a run has seen drawn on the pages of one service. */
export class Album {
    readonly #surfaces = new Map<string, SurfaceMemory>();
    of(id: string): SurfaceMemory {
        const memory = this.#surfaces.get(id) ?? new SurfaceMemory(id);
        this.#surfaces.set(id, memory);
        return memory;
    }
}
