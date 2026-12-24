import { z } from 'zod';
import type { Locator } from 'playwright';
import type { ActionSpec } from '@ade/contracts';
import { approachable } from './addresses.js';
import { clean, confidential, digest, safeUrl } from './privacy.js';
import { readerScript } from './reader.js';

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
    /** In a region that changes by itself, where the first of several equal controls stands. */
    readonly live?: true;
    /** The canvas as a whole. Replaced by what is drawn on it as far as that can be read. */
    readonly canvas?: true;
    readonly target: Locator;
    /** Further elements that nothing but their place tells apart. None of them is used. */
    readonly twins?: readonly Locator[];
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
    live: z.boolean(),
    needsPassword: z.boolean(),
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
const answerSchema = z.object({ dom: localSchema, input: inputSchema });
type Local = z.infer<typeof localSchema>;
type Input = z.infer<typeof inputSchema>;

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
/** The role already tells that it can be used. Anything else has to be inspected to find out. */
export function operable({ role, cursor }: AriaNode): boolean {
    return clickable.has(role) || textRole.has(role) || cursor === 'pointer';
}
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
/** Entries of a feed come and go. Whatever tells them apart would make each a new control. */
const liveItem = ' 실시간 항목';
function settled(text: string, dom: Local): string {
    return dom.live ? text.replaceAll(/\d+/gu, '#') : text;
}
function regionName(part: string, dom: Local): string {
    if (dom.live && /^(?:li|listitem|tr|row|article) /u.test(part))
        return part.replace(/ .*$/su, liveItem);
    return settled(clean(part, 110), dom);
}
function describe(node: AriaNode, dom: Local, live: boolean) {
    const context = dom.region.map((part) => regionName(part, dom)).join(' / ');
    const name = settled(accessibleName(node, dom), dom);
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
            (dom.href !== '' && !approachable(dom.href, live)) ||
            name.includes('[private]') ||
            ['file', 'password', 'hidden', 'email', 'tel'].includes(dom.type),
        ...(dom.href ? { href: safeUrl(dom.href) } : {}),
        ...(dom.submit ? { submit: true } : {}),
        ...(dom.needsPassword ? { needsPassword: true as const } : {}),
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
// Serialized by Playwright. Keep it free of host captures.
function read(el: Element) {
    return globalThis.window.__adeControls?.read(el);
}
/** All in one call. Asking for each detail on its own takes most of the time of a run. */
async function details(target: Locator): Promise<z.infer<typeof answerSchema>> {
    const limit = { timeout: 500 };
    const answer: unknown = await target.evaluate(read, undefined, limit);
    if (answer !== undefined) return answerSchema.parse(answer);
    // A frame can exist without having run the first script of the context.
    const element = await target.elementHandle(limit);
    const frame = await element.ownerFrame();
    await frame?.evaluate(readerScript);
    return answerSchema.parse(await target.evaluate(read, undefined, limit));
}
export async function bindings(target: Locator, node: AriaNode, live = false): Promise<Binding[]> {
    const { dom, input } = await details(target);
    if (dom.hidden) return [];
    const base = describe(node, dom, live);
    if (dom.tag === 'select' || textRole.has(node.role)) return inputs(target, dom, base, input);
    const found = kinds(node, dom).map((kind) => bind(target, dom, { ...base, ...kind }));
    const marks: Pick<Binding, 'live' | 'canvas'> = {
        ...(dom.live ? { live: true } : {}),
        ...(dom.tag === 'canvas' ? { canvas: true } : {}),
    };
    return found.map((item) => ({ ...item, ...marks }));
}
