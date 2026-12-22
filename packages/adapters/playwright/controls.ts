import { z } from 'zod';
import type { Locator } from 'playwright';
import type { ActionSpec } from '@ade/contracts';
import { safeRead } from './addresses.js';
import { clean, confidential, digest, safeUrl } from './privacy.js';

export const nodeSchema = z.object({
    role: z.string().max(64),
    ref: z
        .string()
        .regex(/^(?:f\d+)?e\d+$/)
        .optional(),
    name: z.string().optional(),
    text: z.string().optional(),
    children: z.array(z.unknown()).optional(),
    checked: z.union([z.boolean(), z.literal('mixed')]).optional(),
    disabled: z.boolean().optional(),
    selected: z.boolean().optional(),
    expanded: z.boolean().optional(),
    pressed: z.boolean().optional(),
    cursor: z.string().optional(),
});
export type AriaNode = z.infer<typeof nodeSchema>;
export interface Binding {
    readonly action: ActionSpec;
    readonly target: Locator;
    readonly option?: string;
}
const localSchema = z.object({
    tag: z.string(),
    id: z.string(),
    name: z.string(),
    label: z.string(),
    region: z.array(z.string()),
    type: z.string(),
    autocomplete: z.string(),
    hover: z.boolean(),
    scroll: z.boolean(),
    click: z.boolean(),
    hidden: z.boolean(),
    href: z.string(),
    menu: z.boolean(),
    readonly: z.boolean(),
    submit: z.boolean(),
});
const inputSchema = z.object({
    constraints: z.array(z.string()),
    filled: z.boolean(),
    invalid: z.boolean(),
    options: z.array(
        z.object({
            label: z.string(),
            disabled: z.boolean(),
            selected: z.boolean(),
        })
    ),
});
type Local = z.infer<typeof localSchema>;
type Input = z.infer<typeof inputSchema>;

// Elements that already form a named region keep that meaning.
const listItem =
    ':is(li:not([role]),[role=listitem]):not(dialog,section,form,nav,header,aside,article,fieldset,tr)';
const record = listItem + ',tr,article,[role=row],[role=article]';

// The following functions are serialized by Playwright. Keep them free of host captures.
/** Own text of every enclosing list item, nearest first. Empty for plain menus. */
function itemLabels(el: Element, items: string) {
    const controls =
        'a,button,input,select,textarea,summary,script,style,[role=button],[role=link],[role=menuitem],[role=checkbox],[role=switch]';
    const ownText = (item: Element) => {
        // Without another control, a label only names its own checkbox.
        const separate = item.querySelector('a,button,[role=button],[role=link],[role=menuitem]');
        const excluded = separate ? controls : controls + ',label';
        const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
        const own: string[] = [];
        while (walker.nextNode()) {
            const parent = walker.currentNode.parentElement;
            if (parent?.closest(items) !== item || !parent.checkVisibility()) continue;
            const control = parent.closest(excluded);
            if (!control || control === item || !item.contains(control))
                own.push(walker.currentNode.textContent ?? '');
        }
        return own.join(' ').replaceAll(/\s+/g, ' ').trim().slice(0, 100);
    };
    const labels: string[] = [];
    for (
        let item = el.parentElement?.closest(items) ?? null;
        item;
        item = item.parentElement?.closest(items) ?? null
    ) {
        const label = ownText(item);
        labels.push(/\p{L}/u.test(label) ? label : '');
    }
    return labels;
}
/** Heading or link that names the nearest record. Empty when the control itself is that title. */
function recordTitle(el: Element, records: string) {
    const record = el.parentElement?.closest(records);
    if (!record) return '';
    const text = (node: Element) => node.textContent.replaceAll(/\s+/g, ' ').trim().slice(0, 100);
    const titles = ['h1,h2,h3,h4,h5,h6,[role=heading]', 'a,[role=link]'].flatMap((kind) => [
        ...record.querySelectorAll(kind),
    ]);
    const title = titles.find(
        (node) =>
            node.parentElement?.closest(records) === record &&
            node.checkVisibility() &&
            /\p{L}/u.test(text(node))
    );
    return title && !title.contains(el) && !el.contains(title) ? text(title) : '';
}
interface RecordNames {
    readonly items: string;
    readonly records: string;
    readonly labels: string[];
    readonly title: string;
}
function regionOf(el: Element, { items, records, labels, title }: RecordNames) {
    const region: string[] = [];
    const record = el.parentElement?.closest(records);
    const named = (group: Element) =>
        group.getAttribute('aria-label') ??
        group.querySelector(':scope > :is(legend,h1,h2,h3,h4,th,td,[role=heading],[role=cell])')
            ?.textContent ??
        group.id;
    let parent = el.parentElement;
    while (parent && region.length < 4) {
        const group = parent.closest(
            items +
                ', dialog, section, form, nav, header, aside, article, fieldset, tr, [role=row], [role=dialog], [role=menu], [role=toolbar]'
        );
        if (!group) break;
        parent = group.parentElement;
        const listed = group.matches(items);
        const own = listed ? (labels.shift() ?? '') : named(group);
        const name = own.trim() === '' && group === record && title ? title : own;
        // A menu entry is not a record.
        if (listed && name === '') continue;
        region.unshift((group.getAttribute('role') ?? group.localName) + ' ' + name.slice(0, 100));
    }
    return region;
}
function frameName() {
    const frame = globalThis.frameElement;
    if (!frame) return [];
    return ['frame ' + (frame.getAttribute('title') ?? frame.getAttribute('name') ?? frame.id)];
}
function identity(el: Element) {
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
        href: el instanceof HTMLAnchorElement ? el.href : '',
    };
}
function interactions(el: Element) {
    const modal = el.ownerDocument.querySelector(':modal');
    return {
        hover:
            el.matches('[onmouseenter],[onmouseover],[onpointerenter],[onpointerover]') ||
            el
                .querySelector(
                    ':scope > :is(button,a,ul,[role=menu],[role=menuitem]):not([aria-hidden=false])'
                )
                ?.getClientRects().length === 0,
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

function fieldInfo(el: Element) {
    const constraints = ['required', 'min', 'max', 'minlength', 'maxlength', 'step', 'multiple']
        .filter((k) => el.hasAttribute(k))
        .map((k) => k + '=' + String(el.getAttribute(k)).slice(0, 60));
    const filled =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
            ? el.value.length > 0
            : el.textContent.length > 0;
    const checked = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    const invalid =
        filled && checked && (!el.validity.valid || el.getAttribute('aria-invalid') === 'true');
    const options =
        el instanceof HTMLSelectElement
            ? [...el.options].slice(0, 40).map((opt) => ({
                  label: opt.label,
                  selected: opt.selected,
                  disabled: opt.matches(':disabled'),
              }))
            : [];
    return { constraints, filled, invalid, options };
}
const clickable = new Set([
    'button',
    'link',
    'tab',
    'switch',
    'radio',
    'checkbox',
    'option',
    'treeitem',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'combobox',
    'listbox',
]);
// Ends or starts a session. Only the login hand-over may use it.
const sessionControl =
    /^(?:log|sign)[\s-]?(?:in|out|off)(?:$|\s+(?:with|to|as|of|using|now)\b)|^(?:.{0,12}\s)?로그(?:인|아웃)(?:하기|하러 가기)?$/i;
const textRole = new Set(['textbox', 'searchbox', 'spinbutton']);
function flags(node: AriaNode): Partial<ActionSpec> {
    const checked = node.checked ?? node.pressed;
    return {
        ...(typeof checked === 'boolean' ? { checked } : {}),
        ...(node.expanded === undefined ? {} : { expanded: node.expanded }),
        ...(node.selected === undefined ? {} : { selected: node.selected }),
    };
}

function accessibleName(node: AriaNode, dom: Local) {
    const label =
        dom.tag === 'textarea' || dom.tag === 'select' || textRole.has(node.role) ? '' : dom.label;
    return clean((node.name ?? '') || label || dom.name || dom.id || node.role);
}
function describe(node: AriaNode, dom: Local) {
    const context = dom.region.map((part) => clean(part, 110)).join(' / ');
    const name = accessibleName(node, dom);
    const signature = [dom.name, dom.type, dom.autocomplete, dom.id, name].join(' ');
    return {
        name,
        context,
        role: dom.tag === 'summary' ? 'disclosure' : node.role,
        disabled: node.disabled === true || dom.readonly,
        ambiguous: false,
        sensitive:
            confidential(signature) ||
            sessionControl.test(name) ||
            context.includes('[private]') ||
            (dom.href !== '' && !safeRead(dom.href)) ||
            name.includes('[private]') ||
            ['file', 'password', 'hidden', 'email', 'tel'].includes(dom.type),
        ...(dom.href ? { href: safeUrl(dom.href) } : {}),
        ...(dom.submit ? { submit: true } : {}),
        ...flags(node),
    };
}

function kinds(node: AriaNode, dom: Local): Pick<ActionSpec, 'kind' | 'key'>[] {
    const actions: Pick<ActionSpec, 'kind' | 'key'>[] = [];
    if (clickable.has(node.role) || dom.tag === 'summary' || dom.click || node.cursor === 'pointer')
        actions.push({ kind: 'click' });
    if (dom.menu || dom.hover) actions.push({ kind: 'hover' });
    if (dom.menu) actions.push({ kind: 'press', key: 'ArrowDown' });
    if (node.role === 'dialog' || node.role === 'alertdialog')
        actions.push({ kind: 'press', key: 'Escape' });
    if (dom.scroll) actions.push({ kind: 'scroll' });
    return actions;
}
type Description = ReturnType<typeof describe>;
function bind(target: Locator, dom: Local, spec: Omit<ActionSpec, 'id'>, option?: string): Binding {
    const { context, role, name, kind, href, key } = spec;
    const id = 'a_' + digest([context, role, name, kind, href, key, dom.id, dom.name, option]);
    return { action: { ...spec, id }, target, ...(option === undefined ? {} : { option }) };
}
// The general filter would take the limits of a date field for a phone number.
const calendar = new Set(['date', 'datetime-local', 'month', 'week', 'time']);
const moment =
    /^(?:min|max)=(?:\d{4}-(?:W\d{2}|\d{2}(?:-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?)?)|\d{2}:\d{2}(?::\d{2})?)$/u;
function cleanRule(rule: string, fieldType: string): string {
    return calendar.has(fieldType) && moment.test(rule) ? rule : clean(rule);
}
function inputs(target: Locator, dom: Local, base: Description, input: Input): Binding[] {
    const fieldType = dom.type || dom.tag;
    const constraints = input.constraints.map((rule) => cleanRule(rule, fieldType));
    const common = { ...base, fieldType, constraints };
    if (dom.tag === 'select') {
        return input.options.map((option) =>
            bind(
                target,
                dom,
                {
                    ...common,
                    kind: 'select',
                    option: clean(option.label),
                    selected: option.selected,
                    disabled: base.disabled || option.disabled,
                },
                option.label
            )
        );
    }
    const field = {
        ...common,
        filled: input.filled,
        ...(input.invalid ? { invalid: true } : {}),
    };
    return [
        bind(target, dom, { ...field, kind: 'fill' }),
        bind(target, dom, { ...field, kind: 'press', key: 'Enter', submit: true }),
    ];
}
export async function bindings(target: Locator, node: AriaNode): Promise<Binding[]> {
    const limit = { timeout: 500 };
    const [info, labels, title, frame, flags] = await Promise.all([
        target.evaluate(identity, undefined, limit),
        target.evaluate(itemLabels, listItem, limit),
        target.evaluate(recordTitle, record, limit),
        target.evaluate(frameName, undefined, limit),
        target.evaluate(interactions, undefined, limit),
    ]);
    const names = { items: listItem, records: record, labels, title };
    const region = [...frame, ...(await target.evaluate(regionOf, names, limit))];
    const dom = localSchema.parse({ ...info, ...flags, region });
    if (dom.hidden) return [];
    const base = describe(node, dom);
    if (dom.tag === 'select' || textRole.has(node.role)) {
        const input: unknown = await target.evaluate(fieldInfo, undefined, { timeout: 500 });
        return inputs(target, dom, base, inputSchema.parse(input));
    }
    return kinds(node, dom).map((kind) => bind(target, dom, { ...base, ...kind }));
}
