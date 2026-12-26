import type { ReportUi } from './ui.js';

/** A frame around something larger, with the buttons that change its size. */
interface Sheet {
    readonly frame: HTMLElement;
    readonly content: HTMLElement;
    readonly level: HTMLElement;
}
type Point = readonly [x: number, y: number];
export interface Mounted {
    readonly frame: HTMLElement;
    readonly tools: HTMLElement;
    /** Chooses the first size. The frame has to be on the page by then. */
    readonly start: () => void;
}

/** Lets a person move and enlarge what does not fit on the page. Runs under file://. */
export class ReportCanvas {
    constructor(private readonly u: ReportUi) {}
    mount(content: HTMLElement, label: string): Mounted {
        const { u } = this;
        const frame = u.element('div', '', 'canvas');
        frame.tabIndex = 0;
        frame.setAttribute('role', 'region');
        frame.setAttribute('aria-label', label);
        frame.append(content);
        const sheet = { frame, content, level: u.element('output') };
        this.#turn(sheet);
        this.#drag(frame);
        const start = () => {
            this.#start(sheet);
        };
        return { frame, tools: this.#tools(sheet), start };
    }
    #tools(sheet: Sheet): HTMLElement {
        const { u } = this;
        const step = (by: number) => () => {
            this.#resize(sheet, this.#zoom(sheet) + by, this.#middle(sheet.frame));
        };
        const [less, more] = [u.button('−', step(-0.1)), u.button('+', step(0.1))];
        less.setAttribute('aria-label', '축소');
        more.setAttribute('aria-label', '확대');
        const whole = u.button('전체 보기', () => {
            const [wide, high] = this.#ratios(sheet);
            this.#resize(sheet, Math.min(1, wide, high), [0, 0]);
            sheet.frame.scrollTo(0, 0);
        });
        const tools = u.element('div', '', 'zoom');
        tools.append(less, sheet.level, more, whole);
        return tools;
    }
    #start(sheet: Sheet): void {
        const [wide, high] = this.#ratios(sheet);
        const whole = Math.min(1, wide, high);
        // Smaller letters could not be read. The rest is reached by moving the map.
        const legible = whole >= 0.7 ? whole : Math.max(0.8, Math.min(1, wide));
        this.#resize(sheet, legible, [0, 0]);
    }
    /** The size is kept in the element, so that it is still there after going back. */
    #zoom({ content }: Sheet): number {
        return Number(content.style.zoom) || 1;
    }
    #middle({ clientWidth, clientHeight }: HTMLElement): Point {
        return [clientWidth / 2, clientHeight / 2];
    }
    /** How much of the width and of the height fits into the frame. */
    #ratios({ frame, content }: Sheet): Point {
        const before = content.style.zoom;
        content.style.zoom = '1';
        const { width, height } = content.getBoundingClientRect();
        content.style.zoom = before;
        // Rounded down, so that no scroll bar is left for less than a pixel.
        const [wide, high] = [frame.clientWidth / width, frame.clientHeight / height];
        return [Math.floor(wide * 100) / 100, Math.floor(high * 100) / 100];
    }
    /** What is at the point stays there. */
    #resize(sheet: Sheet, wanted: number, [x, y]: Point): void {
        const { frame, content, level } = sheet;
        const zoom = Math.min(2, Math.max(0.2, wanted));
        const factor = zoom / this.#zoom(sheet);
        const { scrollLeft, scrollTop } = frame;
        content.style.zoom = zoom.toFixed(3);
        level.textContent = String(Math.round(zoom * 100)) + '%';
        frame.scrollTo((scrollLeft + x) * factor - x, (scrollTop + y) * factor - y);
    }
    /** Two fingers on a trackpad arrive as a wheel with the control key as well. */
    #turn(sheet: Sheet): void {
        const { frame } = sheet;
        const turn = (event: WheelEvent) => {
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            const { left, top } = frame.getBoundingClientRect();
            // One notch of a wheel is far more than one step of a trackpad.
            const by = Math.max(-20, Math.min(20, event.deltaY));
            const point = [event.clientX - left, event.clientY - top] as const;
            this.#resize(sheet, this.#zoom(sheet) * Math.exp(-by / 100), point);
        };
        frame.addEventListener('wheel', turn, { passive: false });
    }
    /** Moves the map with the mouse. Fingers do it without help. */
    #drag(frame: HTMLElement): void {
        // The point of the map that is held. It stays under the pointer.
        let from: Point | undefined;
        const release = () => {
            from = undefined;
            frame.classList.remove('held');
        };
        frame.addEventListener('pointerdown', (event) => {
            frame.classList.remove('moved');
            const held = event.pointerType === 'mouse' && event.button === 0;
            const { scrollLeft, scrollTop } = frame;
            from =
                held && this.#within(frame, event)
                    ? [event.clientX + scrollLeft, event.clientY + scrollTop]
                    : undefined;
        });
        frame.addEventListener('pointermove', (event) => {
            // Outside of the map nobody tells that the button was released.
            if (event.buttons % 2 === 0) release();
            if (!from) return;
            const [x, y] = [from[0] - event.clientX, from[1] - event.clientY];
            const far = Math.hypot(x - frame.scrollLeft, y - frame.scrollTop);
            const moved = frame.classList.contains('moved');
            if (!moved && far < 5) return;
            if (!moved) frame.setPointerCapture(event.pointerId);
            frame.classList.add('moved', 'held');
            frame.scrollTo(x, y);
        });
        frame.addEventListener('pointerup', release);
        frame.addEventListener('pointercancel', release);
        this.#hold(frame);
    }
    /** Whether the pointer is on the map and not on its scroll bars. */
    #within(frame: HTMLElement, { clientX, clientY }: PointerEvent): boolean {
        const { left, top } = frame.getBoundingClientRect();
        return clientX - left < frame.clientWidth && clientY - top < frame.clientHeight;
    }
    /** The card on which a move ends was not meant. A key presses it without a pointer. */
    #hold(frame: HTMLElement): void {
        const stop = (event: MouseEvent) => {
            if (!frame.classList.contains('moved') || event.detail === 0) return;
            event.preventDefault();
            event.stopPropagation();
        };
        frame.addEventListener('click', stop, { capture: true });
        frame.addEventListener('dragstart', (event) => {
            event.preventDefault();
        });
    }
}
