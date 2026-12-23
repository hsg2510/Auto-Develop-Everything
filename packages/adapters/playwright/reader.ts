declare global {
    interface Window {
        readonly __adeControls?: ControlReader;
    }
}

/**
 * Runs inside the page, so it must not refer to anything outside of the class. It reads what the
 * accessibility tree does not tell about a control, but never the value of a field.
 */
class ControlReader {
    // Elements that already form a named region keep that meaning.
    readonly #items =
        ':is(li:not([role]),[role=listitem]):not(dialog,section,form,nav,header,aside,article,fieldset,tr)';
    readonly #records = this.#items + ',tr,article,[role=row],[role=article]';
    readonly #controls =
        'a,button,input,select,textarea,summary,script,style,[role=button],[role=link],[role=menuitem],[role=checkbox],[role=switch]';

    read(el: Element) {
        const region = [...this.#frameName(), ...this.#region(el)];
        const dom = { ...this.#identity(el), ...this.#interactions(el), region };
        return { dom, input: this.#field(el) };
    }
    #plain(text: string): string {
        return text.replaceAll(/\s+/g, ' ').trim().slice(0, 100);
    }
    /** Text of a list item that belongs to none of its controls. */
    #ownText(item: Element): string {
        // Without another control, a label only names its own checkbox.
        const separate = item.querySelector('a,button,[role=button],[role=link],[role=menuitem]');
        const excluded = separate ? this.#controls : this.#controls + ',label';
        const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
        const own: string[] = [];
        while (walker.nextNode()) {
            const parent = walker.currentNode.parentElement;
            if (parent?.closest(this.#items) !== item || !parent.checkVisibility()) continue;
            const control = parent.closest(excluded);
            if (!control || control === item || !item.contains(control))
                own.push(walker.currentNode.textContent ?? '');
        }
        return this.#plain(own.join(' '));
    }
    /** Own text of every enclosing list item, nearest first. Empty for plain menus. */
    #itemLabels(el: Element): string[] {
        const labels: string[] = [];
        for (
            let item = el.parentElement?.closest(this.#items) ?? null;
            item;
            item = item.parentElement?.closest(this.#items) ?? null
        ) {
            const label = this.#ownText(item);
            labels.push(/\p{L}/u.test(label) ? label : '');
        }
        return labels;
    }
    /** Heading or link that names the nearest record. Empty when the control itself is that title. */
    #recordTitle(el: Element): string {
        const record = el.parentElement?.closest(this.#records);
        if (!record) return '';
        const titles = ['h1,h2,h3,h4,h5,h6,[role=heading]', 'a,[role=link]'].flatMap((kind) => [
            ...record.querySelectorAll(kind),
        ]);
        const title = titles.find(
            (node) =>
                node.parentElement?.closest(this.#records) === record &&
                node.checkVisibility() &&
                /\p{L}/u.test(this.#plain(node.textContent))
        );
        if (!title || title.contains(el) || el.contains(title)) return '';
        return this.#plain(title.textContent);
    }
    #groupName(group: Element): string {
        const heading = ':scope > :is(legend,h1,h2,h3,h4,th,td,[role=heading],[role=cell])';
        const label = group.getAttribute('aria-label');
        return label ?? group.querySelector(heading)?.textContent ?? group.id;
    }
    #region(el: Element): string[] {
        const region: string[] = [];
        const labels = this.#itemLabels(el);
        const title = this.#recordTitle(el);
        const record = el.parentElement?.closest(this.#records);
        const groups =
            this.#items +
            ', dialog, section, form, nav, header, aside, article, fieldset, tr, [role=row], [role=dialog], [role=menu], [role=toolbar]';
        let parent = el.parentElement;
        while (parent && region.length < 4) {
            const group = parent.closest(groups);
            if (!group) break;
            parent = group.parentElement;
            const listed = group.matches(this.#items);
            const own = listed ? (labels.shift() ?? '') : this.#groupName(group);
            const name = own.trim() === '' && group === record && title ? title : own;
            // A menu entry is not a record.
            if (listed && name === '') continue;
            const role = group.getAttribute('role') ?? group.localName;
            region.unshift(role + ' ' + name.slice(0, 100));
        }
        return region;
    }
    #frameName(): string[] {
        const frame = globalThis.frameElement;
        if (!frame) return [];
        const name = frame.getAttribute('title') ?? frame.getAttribute('name') ?? frame.id;
        return ['frame ' + name];
    }
    #identity(el: Element) {
        return {
            id: el.id,
            tag: el.localName,
            name: el.getAttribute('name') ?? '',
            label: el.getAttribute('title') ?? el.firstChild?.textContent?.slice(0, 100) ?? '',
            type: el instanceof HTMLInputElement ? el.type : (el.getAttribute('type') ?? ''),
            autocomplete: el.getAttribute('autocomplete') ?? '',
            readonly: el.matches('[readonly],[aria-readonly=true]'),
            click: el.hasAttribute('onclick'),
            menu: el.matches('[aria-haspopup]:not([aria-haspopup=false])'),
            // A script instead of an address makes a link a button.
            href: el instanceof HTMLAnchorElement && el.protocol !== 'javascript:' ? el.href : '',
        };
    }
    #interactions(el: Element) {
        const modal = el.ownerDocument.querySelector(':modal');
        const inner =
            ':scope > :is(button,a,ul,[role=menu],[role=menuitem]):not([aria-hidden=false])';
        return {
            hover:
                el.matches('[onmouseenter],[onmouseover],[onpointerenter],[onpointerover]') ||
                el.querySelector(inner)?.getClientRects().length === 0,
            live: globalThis.window.__ade?.inside(el) === true,
            scroll:
                el.scrollHeight > el.clientHeight + 10 &&
                ['scroll', 'auto'].includes(getComputedStyle(el).overflowY),
            hidden:
                !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
                el.closest('[inert]') !== null ||
                (modal !== null && !modal.contains(el)),
            submit: el.matches(
                'input[type=submit],input[type=image],button[type=submit],form button:not([type])'
            ),
        };
    }
    #field(el: Element) {
        const rules = ['required', 'min', 'max', 'minlength', 'maxlength', 'step', 'multiple'];
        const constraints = rules
            .filter((rule) => el.hasAttribute(rule))
            .map((rule) => rule + '=' + String(el.getAttribute(rule)).slice(0, 60));
        const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
        const filled = (field ? el.value : el.textContent).length > 0;
        const invalid =
            filled && field && (!el.validity.valid || el.getAttribute('aria-invalid') === 'true');
        const choices = el instanceof HTMLSelectElement ? [...el.options].slice(0, 40) : [];
        const options = choices.map((option) => ({
            label: option.label,
            selected: option.selected,
            disabled: option.matches(':disabled'),
        }));
        return { constraints, filled, invalid, options };
    }
}
/** Source of the script that puts the reader into a page or frame, at most once. */
export const readerScript =
    "globalThis.__adeControls||void Object.defineProperty(globalThis,'__adeControls',{value:new (" +
    ControlReader.toString() +
    ')()});';
