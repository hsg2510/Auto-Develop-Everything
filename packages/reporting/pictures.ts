import type { Picture } from '@ade/contracts';
import type { ReportUi } from './ui.js';

export interface Region {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** A control on the screen where it was used. */
export interface Used {
    readonly stateId: string;
    readonly actionId: string;
}
interface Shown {
    readonly source: string;
    // Absent for captures of versions that kept only what was visible without scrolling.
    readonly picture: Picture | undefined;
}

/** Shows captures and parts of them. The emitted class runs under file:// without dependencies. */
export class ReportPictures {
    readonly #sources = new Map<string, string>();
    constructor(
        private readonly u: ReportUi,
        private readonly captures: Readonly<Record<string, string>>
    ) {
        u.source = (id) => this.source(id);
    }
    /** Pictures inside the report become short addresses, so using one twice costs nothing. */
    source(id: string): string {
        const known = this.#sources.get(id);
        if (known !== undefined) return known;
        const file = this.u.evidence.get(id)?.path ?? '';
        const data = this.captures[id];
        let address = file;
        if (data !== undefined) {
            const bytes = Uint8Array.from(atob(data), (c) => c.codePointAt(0) ?? 0);
            const type = file.endsWith('.webp') ? 'image/webp' : 'image/png';
            address = URL.createObjectURL(new Blob([bytes], { type }));
        }
        this.#sources.set(id, address);
        return address;
    }
    #of(stateId: string): Shown | undefined {
        const state = this.u.states.get(stateId);
        const id =
            state?.picture?.evidenceId ??
            state?.evidenceIds.find((key) => this.u.evidence.get(key)?.kind === 'screenshot');
        if (id === undefined || this.u.evidence.get(id)?.missing === true) return;
        return { source: this.source(id), picture: state?.picture };
    }
    picture(stateId: string): Picture | undefined {
        return this.#of(stateId)?.picture;
    }
    known(stateId: string): boolean {
        return this.#of(stateId) !== undefined;
    }
    /** What is seen first on this screen. */
    thumb(stateId: string, label: string): HTMLElement {
        const shown = this.#of(stateId);
        if (!shown) return this.u.element('div', '캡처 없음', 'shot none');
        const { picture } = shown;
        if (!picture) return this.#frame(shown, label);
        const { width, view } = picture;
        return this.#frame(shown, label, { x: 0, y: view.top, width, height: width * 0.5625 });
    }
    /** A part of the capture. */
    detail(stateId: string, region: Region, label: string): HTMLElement | undefined {
        const shown = this.#of(stateId);
        if (!shown?.picture || region.y >= shown.picture.height) return;
        return this.#frame(shown, label, region);
    }
    /** The surroundings of a used control in the state that followed. */
    after({ stateId, actionId }: Used, result: string, label: string): HTMLElement | undefined {
        const region = this.around(stateId, actionId, 0.62, 520);
        const spot = this.spot(stateId, actionId);
        if (!region || !spot) return;
        const y = Math.max(0, region.y + this.#moved(stateId, result, spot.y));
        return this.detail(result, { ...region, y }, label);
    }
    /** Something further up may have grown too. The nearest control above shows by how much. */
    #moved(before: string, after: string, place: number): number {
        const now = this.#heights(after);
        let nearest = -Infinity;
        let moved = 0;
        for (const [id, y] of this.#heights(before)) {
            const later = now.get(id);
            if (later === undefined || y > place || y < nearest) continue;
            nearest = y;
            moved = later - y;
        }
        return moved;
    }
    /** Where the controls are that stand in one place only. */
    #heights(stateId: string): ReadonlyMap<string, number> {
        const groups = Map.groupBy(this.picture(stateId)?.spots ?? [], (spot) => spot.actionId);
        const heights = new Map<string, number>();
        for (const [id, [spot, ...twins]] of groups)
            if (spot && twins.length === 0) heights.set(id, spot.y);
        return heights;
    }
    spot(stateId: string, actionId: string): Region | undefined {
        return this.picture(stateId)?.spots.find((spot) => spot.actionId === actionId);
    }
    /** A part of the capture with the given proportions around a control. */
    around(stateId: string, actionId: string, ratio: number, least: number): Region | undefined {
        const picture = this.picture(stateId);
        const spot = this.spot(stateId, actionId);
        if (!picture || !spot) return;
        const width = Math.min(picture.width, Math.max(least, spot.width * 1.25));
        const height = width * ratio;
        const x = spot.x + spot.width / 2 - width / 2;
        const lead = spot.height > height * 0.8 ? height * 0.08 : (height - spot.height) / 2;
        return {
            x: Math.max(0, Math.min(picture.width - width, x)),
            y: Math.max(0, Math.min(picture.height - height, spot.y - lead)),
            width,
            height,
        };
    }
    /** A part of the capture that holds several controls, such as those of a form. */
    over(
        stateId: string,
        ids: readonly string[],
        ratio: number,
        least: number
    ): Region | undefined {
        const picture = this.picture(stateId);
        const spots = ids.flatMap((id) => this.spot(stateId, id) ?? []);
        if (!picture || spots.length === 0) return;
        const left = Math.min(...spots.map(({ x }) => x)) - 40;
        const right = Math.max(...spots.map(({ x, width }) => x + width)) + 40;
        // Labels usually stand above their fields.
        const top = Math.max(0, Math.min(...spots.map(({ y }) => y)) - 100);
        const bottom = Math.max(...spots.map(({ y, height }) => y + height)) + 40;
        const wanted = Math.max(least, right - left, (bottom - top) / ratio);
        const width = Math.min(picture.width, wanted);
        const x = (left + right) / 2 - width / 2;
        const height = width * ratio;
        return {
            x: Math.max(0, Math.min(picture.width - width, x)),
            y: Math.max(0, Math.min(picture.height - height, top)),
            width,
            height,
        };
    }
    /** The control that was used, as it looked, with a ring around it. */
    control(stateId: string, actionId: string, label: string): HTMLElement | undefined {
        const region = this.around(stateId, actionId, 0.3, 360);
        const spot = this.spot(stateId, actionId);
        const box = region && this.detail(stateId, region, label);
        if (box && spot) box.append(this.ring(spot, region));
        return box;
    }
    ring(spot: Region, within: Region): HTMLElement {
        const ring = this.u.element('i', '', 'ring');
        this.place(ring, spot, within);
        return ring;
    }
    place(target: HTMLElement, spot: Region, within: Region): void {
        const { style } = target;
        style.left = String(((spot.x - within.x) / within.width) * 100) + '%';
        style.top = String(((spot.y - within.y) / within.height) * 100) + '%';
        style.width = String((spot.width / within.width) * 100) + '%';
        style.height = String((spot.height / within.height) * 100) + '%';
    }
    #frame({ source, picture }: Shown, label: string, region?: Region): HTMLElement {
        const box = this.u.element('div', '', 'shot');
        const image = this.u.element('img');
        image.alt = label;
        image.loading = 'lazy';
        image.decoding = 'async';
        if (picture && region) {
            box.style.aspectRatio = String(region.width) + '/' + String(region.height);
            const all = { x: 0, y: 0, width: picture.width, height: picture.height };
            image.className = 'part';
            this.place(image, all, region);
        }
        image.src = source;
        box.append(image);
        return box;
    }
}
