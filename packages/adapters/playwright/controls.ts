import { z } from 'zod';
import type { Locator } from 'playwright';
import type { ActionSpec } from '@ade/contracts';
import { safeRead } from './network.js';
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

// The following functions are serialized by Playwright. Keep them free of host captures.
function regionOf(el: Element) {
    const region: string[] = [];
    let parent = el.parentElement;
    while (parent && region.length < 4) {
        const group = parent.closest(
            'dialog, section, form, nav, header, aside, article, fieldset, tr, [role=row], [role=dialog], [role=menu], [role=toolbar]'
        );
        if (!group) break;
        const name =
            group.getAttribute('aria-label') ??
            group.querySelector(':scope > :is(legend,h1,h2,h3,h4,th,td,[role=heading],[role=cell])')
                ?.textContent ??
            group.id;
        region.unshift((group.getAttribute('role') ?? group.localName) + ' ' + name.slice(0, 100));
        parent = group.parentElement;
    }
    const frame = globalThis.frameElement;
    if (frame)
        region.unshift(
            'frame ' + (frame.getAttribute('title') ?? frame.getAttribute('name') ?? frame.id)
        );
    return region;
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
    const options =
        el instanceof HTMLSelectElement
            ? [...el.options].slice(0, 40).map((opt) => ({
                  label: opt.label,
                  selected: opt.selected,
                  disabled: opt.matches(':disabled'),
              }))
            : [];
    return { constraints, filled, options };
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
function inputs(target: Locator, dom: Local, base: Description, input: Input): Binding[] {
    const fieldType = dom.type || dom.tag;
    const constraints = input.constraints.map((rule) => clean(rule));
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
    const field = { ...common, filled: input.filled };
    return [
        bind(target, dom, { ...field, kind: 'fill' }),
        bind(target, dom, { ...field, kind: 'press', key: 'Enter', submit: true }),
    ];
}
export async function bindings(target: Locator, node: AriaNode): Promise<Binding[]> {
    const [info, region, flags] = await Promise.all([
        target.evaluate(identity, undefined, { timeout: 500 }),
        target.evaluate(regionOf, undefined, { timeout: 500 }),
        target.evaluate(interactions, undefined, { timeout: 500 }),
    ]);
    const dom = localSchema.parse({ ...info, ...flags, region });
    if (dom.hidden) return [];
    const base = describe(node, dom);
    if (dom.tag === 'select' || textRole.has(node.role)) {
        const input: unknown = await target.evaluate(fieldInfo, undefined, { timeout: 500 });
        return inputs(target, dom, base, inputSchema.parse(input));
    }
    return kinds(node, dom).map((kind) => bind(target, dom, { ...base, ...kind }));
}
