import type { CheckFault } from '@ade/contracts';

/** Text of a page. Marks tell where elements meet and which parts are fully transparent. */
export interface Passage {
    /** As written in the document, which is also what an outline shows. */
    raw: string;
    /** As drawn, for example in capital letters. */
    shown: string;
}
export interface Choice {
    readonly controls: readonly Node[];
    /** Rows, entries, dialogs and other surroundings that have a role. */
    readonly holders: readonly Node[];
    /** Holders that have the wanted text in their accessible name. */
    readonly named: readonly Node[];
    readonly inside: string | undefined;
    /** Only controls that consist of exactly this text. */
    readonly text: string | undefined;
}
export interface ControlState {
    readonly checked: boolean | undefined;
    readonly disabled: boolean;
    readonly fixed: boolean;
    readonly values: readonly string[];
}
/** `secret`: whoever reads the state has to hide the value. */
export interface ElementState {
    readonly tag: string;
    readonly type: string | null;
    readonly text: string;
    readonly value: string | null;
    readonly option: string | null;
    readonly checked: boolean | null;
    readonly disabled: boolean;
    readonly attributes: Record<string, string>;
    readonly secret: boolean;
}
export type PageChange = Extract<CheckFault, { kind: 'page' }>['change'];
export interface Point {
    readonly x: number;
    readonly y: number;
}
declare global {
    interface Window {
        readonly __adeQa?: PageKit;
    }
}

/**
 * Runs inside the page from its first script on, so it must not refer to anything outside of
 * the class.
 */
export class PageKit {
    #version = 0;
    readonly #unread = new Set(
        (
            'head script style template noscript select textarea datalist iframe object ' +
            'video audio canvas title desc metadata'
        ).split(' ')
    );
    // Reaching beyond one of these would leave the entry that a control belongs to.
    readonly #border =
        'html,body,main,li,tr,article,dialog,fieldset,[role=main],[role=row],[role=listitem],' +
        '[role=article],[role=group],[role=region],[role=dialog],[role=alertdialog]';

    constructor() {
        new MutationObserver((records) => {
            // Styles change with every picture of an animation.
            if (records.some(({ attributeName }) => attributeName !== 'style')) this.#version++;
        }).observe(document, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
        });
    }

    /** Differs after every change and in every document. */
    sample(): { readonly mark: string; readonly busy: boolean } {
        const waiting = '[aria-busy=true],progress:indeterminate';
        const busy = [...document.querySelectorAll(waiting)].some((el) => this.#rendered(el));
        return {
            mark: [performance.timeOrigin, this.#version].join(':'),
            busy: document.readyState === 'loading' || busy,
        };
    }
    text(root: Element = document.documentElement): Passage {
        const out: Passage = { raw: '', shown: '' };
        this.#read(root, out, false);
        return out;
    }
    passwords(): string[] {
        const fields = document.querySelectorAll<HTMLInputElement>('input[type=password]');
        return [...fields].map(({ value }) => value).filter((value) => value !== '');
    }
    /** Positions of the controls that a person could mean and use now. */
    pick({ controls, holders, named, inside, text }: Choice): number[] {
        const usable = controls
            .filter((node) => node instanceof Element)
            .filter((el) => this.#visible(el))
            .filter((el) => text === undefined || this.#words(el).includes(this.#squash(text)));
        const surroundings = holders.filter((node) => node instanceof Element);
        const near =
            inside === undefined
                ? usable
                : this.#inside(usable, surroundings, {
                      wanted: this.#squash(inside),
                      named: new Set(named),
                  });
        // Whatever lies behind an open modal dialog cannot be reached.
        const modals = [...document.querySelectorAll('dialog:modal,[aria-modal=true]')].filter(
            (modal) => this.#rendered(modal)
        );
        const front = near.filter((el) => modals.some((modal) => this.#holds(modal, el)));
        return (front.length > 0 ? front : near).map((el) => controls.indexOf(el));
    }
    state(node: Node): ControlState {
        const el = node instanceof Element ? node : document.documentElement;
        const locked = 'readOnly' in el && el.readOnly === true;
        return {
            checked: this.#checked(el),
            disabled: el.matches(':disabled') || el.closest('[aria-disabled=true]') !== null,
            fixed: locked || el.getAttribute('aria-readonly') === 'true',
            values: this.#values(el),
        };
    }
    /** What the document holds for each element that a person can see, in its order. */
    inspect(nodes: readonly Node[]): ElementState[] {
        return nodes
            .filter((node) => node instanceof Element)
            .filter((el) => this.#visible(el))
            .map((el) => {
                const field =
                    el instanceof HTMLInputElement ||
                    el instanceof HTMLTextAreaElement ||
                    el instanceof HTMLSelectElement;
                return {
                    tag: el.localName,
                    type: el.getAttribute('type'),
                    text: this.text(el)
                        .raw.replaceAll('\u0001', '')
                        .replaceAll(/[\s\u0002\u0003]+/gu, ' ')
                        .trim(),
                    value: field ? el.value : null,
                    option: el instanceof HTMLSelectElement ? (this.#values(el)[0] ?? null) : null,
                    checked: this.#checked(el) ?? null,
                    disabled: this.state(el).disabled,
                    attributes: this.#attributes(el),
                    secret: el.matches('[type=password],[autocomplete*=one-time]'),
                };
            });
    }
    /** Puts a defect into the page. Returns how many elements are different afterwards. */
    disturb({ nodes, change }: { nodes: readonly Node[]; change: PageChange }): number {
        const elements = nodes.filter((node) => node instanceof HTMLElement);
        return elements.filter((el) => this.#disturb(el, change)).length;
    }
    /**
     * Texts, values and choices of a part of the page in their order, one below the other. A
     * password is left out. So is whether a control is disabled, which often follows from the
     * last click alone.
     */
    content(node: Node): string {
        if (!(node instanceof Element)) return '';
        const { raw } = this.text(node);
        const inputs = 'input:not([type=hidden],[type=password]),select,textarea';
        const choices = '[aria-checked],[aria-pressed],[aria-selected]';
        const parts = [node, ...node.querySelectorAll('*')].filter(
            (el) => el.matches(`${inputs},${choices}`) && this.#visible(el)
        );
        const states = parts.map((el) => {
            const checked = this.#checked(el);
            if (checked !== undefined) return checked ? '[x]' : '[ ]';
            return `[${this.#values(el)[0] ?? ''}]`;
        });
        return [raw.replaceAll(/[\s\u0001-\u0003]+/gu, ' ').trim(), ...states].join('\n');
    }
    /**
     * A drawn box often stands in front of the real input or replaces it. Returns the point
     * where a person would click then.
     */
    grip(node: Node): Point | undefined {
        if (!(node instanceof HTMLInputElement) || !/^(?:checkbox|radio)$/u.test(node.type)) return;
        const labels = this.#labels(node).filter((label) => this.#rendered(label));
        const [first] = labels;
        if (!first) return;
        (this.#rendered(node) ? node : first).scrollIntoView({ block: 'center' });
        if (this.#hit(node)?.element === node) return;
        for (const area of [node, ...labels.flatMap((label) => [label, ...label.children])]) {
            const { element, point } = this.#hit(area) ?? {};
            const own = element !== undefined && labels.some((label) => label.contains(element));
            if (own && element.closest('a,button') === null) return point;
        }
        return;
    }
    /** Position of a choice in a list, or -1. Undefined for lists that a script draws. */
    option(node: Node, label: string): number | undefined {
        if (!(node instanceof HTMLSelectElement)) return;
        const wanted = this.#squash(label);
        return [...node.options].findIndex(
            (option) =>
                !option.matches(':disabled') &&
                (this.#squash(option.label) === wanted || this.#squash(option.text) === wanted)
        );
    }

    #disturb(el: HTMLElement, change: PageChange): boolean {
        if (change.to === 'removed') {
            // The script of the page may still hold the element, so it stays in the document.
            const shown = this.#visible(el);
            el.style.setProperty('display', 'none', 'important');
            return shown;
        }
        if (change.to === 'text') {
            const differs = el.textContent !== change.text;
            if (differs) el.textContent = change.text;
            return differs;
        }
        if (change.to === 'disabled') {
            const before = this.state(el).disabled;
            el.toggleAttribute('disabled', change.disabled);
            if (!change.disabled) el.removeAttribute('aria-disabled');
            return this.state(el).disabled !== before;
        }
        if (change.to === 'checked') {
            const before = this.#checked(el);
            if (el instanceof HTMLInputElement) el.checked = change.checked;
            else el.setAttribute('aria-checked', String(change.checked));
            return this.#checked(el) !== before;
        }
        if (!('value' in el) || el.value === change.value) return false;
        el.value = change.value;
        return el.value === change.value;
    }
    #attributes(el: Element): Record<string, string> {
        const left = new Set(['value', 'style']);
        const entries = [...el.attributes]
            .filter(({ name }) => !left.has(name) && !name.startsWith('on'))
            .map(({ name, value }) => [name, value]);
        return Object.fromEntries(entries) as Record<string, string>;
    }

    #read(node: Element, out: Passage, faded: boolean): void {
        const style = getComputedStyle(node);
        if (this.#absent(node, style)) return;
        const inline = /^(?:inline|contents|ruby)/u.test(style.display) && node.localName !== 'br';
        const edge = inline ? '\u0001' : ' ';
        const fades = !faded && this.#transparent(node, style);
        this.#add(out, edge + (fades ? '\u0002' : ''));
        this.#add(out, this.#generated(node, '::before'), style);
        for (const child of this.#children(node)) {
            if (child instanceof Text) this.#add(out, child.data, style);
            else if (child instanceof Element) this.#read(child, out, faded || fades);
        }
        this.#add(out, this.#generated(node, '::after'), style);
        this.#add(out, (fades ? '\u0003' : '') + edge);
    }
    #add(out: Passage, text: string, style?: CSSStyleDeclaration): void {
        if (style && style.visibility !== 'visible') return;
        out.raw += text;
        const drawn = {
            uppercase: () => text.toUpperCase(),
            lowercase: () => text.toLowerCase(),
            capitalize: () => text.replaceAll(/(?<=^|\s)\S/gu, (letter) => letter.toUpperCase()),
        }[style?.textTransform ?? ''];
        out.shown += drawn?.() ?? text;
    }
    #absent(node: Element, style: CSSStyleDeclaration): boolean {
        if (this.#unread.has(node.localName) || style.display === 'none') return true;
        return style.display !== 'contents' && !node.checkVisibility();
    }
    #transparent(node: Element, style: CSSStyleDeclaration): boolean {
        if (style.opacity === '0') return true;
        const folded = node instanceof HTMLElement && node.offsetHeight * node.offsetWidth === 0;
        return (
            folded && style.overflow !== 'visible' && !/^(?:inline|contents)$/u.test(style.display)
        );
    }
    #generated(node: Element, part: '::before' | '::after'): string {
        const { content } = getComputedStyle(node, part);
        return /^"(?<text>.*)"$/su.exec(content)?.groups?.['text'] ?? '';
    }
    #children(node: Element): readonly Node[] {
        if (node instanceof HTMLInputElement) {
            const labelled = /^(?:submit|reset|button)$/u.test(node.type);
            return labelled ? [new Text(node.value)] : [];
        }
        if (node instanceof HTMLDetailsElement && !node.open)
            return [...node.children].filter(({ localName }) => localName === 'summary');
        if (node instanceof HTMLSlotElement) {
            const assigned = node.assignedNodes({ flatten: true });
            if (assigned.length > 0) return assigned;
        }
        return [...(node.shadowRoot ?? node).childNodes];
    }

    #squash(text: string): string {
        return text.normalize('NFC').replaceAll(/[\s\u0001-\u0003\u00AD\u200B\uFEFF]+/gu, '');
    }
    #words(el: Element): string[] {
        const { raw, shown } = this.text(el);
        return [this.#squash(raw), this.#squash(shown)];
    }
    #rendered(el: Element): boolean {
        if (getComputedStyle(el).visibility !== 'visible') return false;
        return [...el.getClientRects()].some(({ width, height }) => width > 0 && height > 0);
    }
    #labels({ labels }: HTMLInputElement): HTMLLabelElement[] {
        return labels ? [...labels] : [];
    }
    #visible(el: Element): boolean {
        if (this.#rendered(el)) return true;
        if (getComputedStyle(el).display === 'contents')
            return [...el.children].some((child) => this.#visible(child));
        // The input behind a drawn switch often has no size at all.
        const switched = el instanceof HTMLInputElement && /^(?:checkbox|radio)$/u.test(el.type);
        return switched && this.#labels(el).some((label) => this.#rendered(label));
    }
    #holds(outer: Element, inner: Element): boolean {
        for (let node: Node | null = inner; node; node = node.parentNode) {
            if (node === outer) return true;
            if (node instanceof ShadowRoot) node = node.host;
            if (node === outer) return true;
        }
        return false;
    }

    #inside(
        controls: readonly Element[],
        holders: readonly Element[],
        { wanted, named }: { readonly wanted: string; readonly named: ReadonlySet<Node> }
    ): Element[] {
        const known = new Map<Element, boolean>();
        const about = (el: Element) => {
            const answer = known.get(el) ?? (named.has(el) || this.#mentions(el, wanted));
            known.set(el, answer);
            return answer;
        };
        const holding = holders.filter(
            (el) =>
                controls.some((control) => el !== control && this.#holds(el, control)) && about(el)
        );
        const entries = holding.length > 0 ? holding : this.#entries(controls, about);
        let nearest = entries.filter(
            (el) => !entries.some((other) => other !== el && this.#holds(el, other))
        );
        // `Task 1` also occurs in the row of `Task 10`.
        const exact = nearest.filter((el) => this.#titled(el, wanted));
        if (nearest.length > 1 && exact.length > 0) nearest = exact;
        return controls.filter((control) => nearest.some((el) => this.#holds(el, control)));
    }
    /**
     * Cards and rows are often plain elements without a role. The first surrounding that says
     * anything besides its controls is the entry. With several controls of the same name, the
     * nearest surrounding with the text tells them apart just as well.
     */
    #entries(controls: readonly Element[], about: (el: Element) => boolean): Element[] {
        const entries = new Set<Element>();
        for (const control of controls) {
            let bare = true;
            let el = control.parentElement;
            while (el && !el.matches(this.#border)) {
                if (about(el)) {
                    if (bare || controls.length > 1) entries.add(el);
                    break;
                }
                bare &&= !this.#says(el);
                el = el.parentElement;
            }
        }
        return [...entries];
    }
    #texts(el: Element): string[] {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const texts: string[] = [];
        while (walker.nextNode()) texts.push(walker.currentNode.textContent ?? '');
        return texts;
    }
    #says(el: Element): boolean {
        const controls = [...el.querySelectorAll('button,a,select,textarea,[role=button]')];
        const own = this.#squash(this.#texts(el).join(''));
        return own !== controls.map((item) => this.#squash(this.#texts(item).join(''))).join('');
    }
    #mentions(el: Element, wanted: string): boolean {
        if (this.#words(el).some((words) => words.includes(wanted))) return true;
        return this.#fields(el).some((value) => value.includes(wanted));
    }
    #fields(el: Element): string[] {
        const fields = el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
            'input:not([type=password],[type=hidden]),textarea'
        );
        return [...fields].map(({ value }) => this.#squash(value));
    }
    #titled(el: Element, wanted: string): boolean {
        const parts = [...el.querySelectorAll('*')].map((part) => part.textContent);
        return [...parts, ...this.#texts(el), ...this.#fields(el)].some(
            (part) => this.#squash(part) === wanted
        );
    }

    #hit(area: Element): { readonly element: Element; readonly point: Point } | undefined {
        const { left, top, width, height } = area.getBoundingClientRect();
        const point = { x: left + width / 2, y: top + height / 2 };
        const element = document.elementFromPoint(point.x, point.y);
        return element ? { element, point } : undefined;
    }
    #checked(el: Element): boolean | undefined {
        if (el instanceof HTMLInputElement && /^(?:checkbox|radio)$/u.test(el.type))
            return el.checked;
        if (el instanceof HTMLOptionElement) return el.selected;
        const names = ['aria-checked', 'aria-pressed', 'aria-selected'];
        const value = names.map((name) => el.getAttribute(name)).find((state) => state !== null);
        return value === 'true' || value === 'false' ? value === 'true' : undefined;
    }
    #values(el: Element): string[] {
        if (el instanceof HTMLSelectElement) {
            const labels = [...el.selectedOptions].map(({ label }) => label);
            return [labels.join(', '), el.value];
        }
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return [el.value];
        const stated = [el.getAttribute('aria-valuetext'), el.getAttribute('aria-valuenow')];
        const text = this.text(el).raw.replaceAll(/[\u0001-\u0003]/gu, '');
        return [...stated.filter((value) => value !== null), text];
    }
}
/** Source of the script that every page and frame runs first. */
export const pageKitScript =
    "globalThis.__adeQa||void Object.defineProperty(globalThis,'__adeQa',{value:new (" +
    PageKit.toString() +
    ')()});';
