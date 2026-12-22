import type ts from 'typescript';
import type { Need } from '@ade/contracts';
import { both, type Conditions, type Outcome, type Term } from './conditions.js';
import {
    libraryRole,
    roleOf,
    type Choice,
    type Label,
    type Role,
    type Sketch,
} from './controls.js';
import {
    childrenOf,
    given,
    isElement,
    isIntrinsic,
    originOf,
    propsOf,
    tagOf,
    openingOf,
    type Element,
} from './elements.js';
import type { Context } from './context.js';
import type { Resolver } from './resolver.js';
import { joinPath } from './routes.js';
import { safeText } from './secrets.js';
import { addressOf, emptyTrace, Tracer, type Trace } from './trace.js';
import { literalOf, type BagValue, type Env, type Value } from './values.js';
import { HOLE, plain, Wordings, type Wording } from './wording.js';

interface Entered {
    readonly ctx: Context;
    // What it takes for the element itself to be shown.
    readonly hidden: Outcome;
}
const areas = new Set([
    'dialog',
    'section',
    'form',
    'nav',
    'header',
    'aside',
    'article',
    'fieldset',
    'tr',
]);
const areaRoles = new Set(['dialog', 'alertdialog', 'row', 'menu', 'toolbar']);
const headings = /^(?:legend|h[1-4]|th)$/u;
const handlers = [
    'onClick',
    'onChange',
    'onInput',
    'onSelect',
    'onPress',
    'onCheckedChange',
    'onValueChange',
];
const limits = ['min', 'max', 'minLength', 'maxLength', 'step'];
const NOTHING: readonly Wording[] = [{ text: '', when: [] }];

function readable(names: readonly Wording[]): boolean {
    return names.some(({ text }) => plain(text) !== '');
}
function merge(one: Trace, other: Trace): Trace {
    return {
        changes: [...one.changes, ...other.changes],
        calls: [...one.calls, ...other.calls],
        opens: [...one.opens, ...other.opens],
    };
}

/** Turns elements into controls and areas, with the names that a browser would give them. */
export class Drawer {
    readonly wordings: Wordings;
    readonly tracer: Tracer;
    /** Texts by the id of the control or element that they belong to. */
    readonly labels = new Map<string, Label>();
    readonly texts = new Map<string, Label>();
    constructor(
        private readonly resolver: Resolver,
        private readonly conditions: Conditions
    ) {
        this.wordings = new Wordings(resolver, conditions, (node, env) => this.#text(node, env));
        this.tracer = new Tracer(resolver, conditions, this.wordings);
    }

    #read(value: Value | undefined): string | undefined {
        return value && literalOf(this.resolver.resolve(value));
    }
    /** Text of an element as part of a name. */
    #text(node: ts.JsxChild, env: Env): readonly Wording[] {
        if (!isElement(node))
            return 'openingFragment' in node
                ? this.wordings.children(childrenOf(node), env)
                : NOTHING;
        const tag = tagOf(node);
        const props = propsOf(node, env, this.resolver);
        const { items } = props;
        if (
            this.#read(items.get('aria-hidden')) === 'true' ||
            this.#isTrue(items.get('aria-hidden'))
        )
            return NOTHING;
        const label = items.get('aria-label') ?? (tag === 'img' ? items.get('alt') : undefined);
        if (label) return this.wordings.of(label);
        if (['input', 'select', 'textarea', 'style', 'script'].includes(tag)) return NOTHING;
        const children = items.get('children');
        if (isIntrinsic(node)) return children ? this.wordings.of(children) : NOTHING;
        const component = this.#component(node, env);
        if (component?.kind !== 'function') return children ? this.wordings.of(children) : NOTHING;
        const shown = this.resolver.result(component, [props]);
        return shown ? this.wordings.of(shown) : [{ text: HOLE, when: [] }];
    }
    #component(node: Element, env: Env): Value | undefined {
        const { tagName } = openingOf(node);
        return this.resolver.of(tagName as ts.Identifier | ts.PropertyAccessExpression, env);
    }
    #isTrue(value: Value | undefined): boolean {
        return value !== undefined && this.conditions.of(value, false) === null;
    }
    #label(value: Value | undefined, node: ts.Node): Label | undefined {
        if (!value) return undefined;
        const names = this.wordings.of(value);
        return readable(names)
            ? { names, origin: originOf(value, this.resolver, node) }
            : undefined;
    }

    /** Applies what an element means for everything inside of it. */
    enter(node: Element, props: BagValue, ctx: Context): Entered {
        const { items } = props;
        const tag = tagOf(node);
        const label = this.#remember(node, tag, props) ?? ctx.label;
        const role = this.#read(items.get('role')) ?? '';
        const title =
            areas.has(tag) || areaRoles.has(role) ? this.#title(node, props, ctx.env) : '';
        const region = title === '' ? ctx.region : [...ctx.region, title];
        const off = tag === 'fieldset' ? given(props, 'disabled') : undefined;
        const enabled = off ? both(ctx.enabled, this.conditions.of(off, false)) : ctx.enabled;
        const form = tag === 'form' ? { trace: this.#submit(props) } : ctx.form;
        const fold = tag === 'details' ? this.#fold(node, props, ctx.env) : ctx.fold;
        const shown = tag === 'summary' ? ctx.shown.filter((term) => term !== ctx.fold) : ctx.shown;
        return {
            hidden: enabled ? this.#visible(tag, props, fold) : null,
            ctx: { ...ctx, region, form, label, shown, fold, enabled: enabled ?? [] },
        };
    }
    #visible(tag: string, props: BagValue, fold: Term | undefined): Outcome {
        const hide = given(props, 'hidden');
        const open = tag === 'dialog' ? given(props, 'open') : undefined;
        const visible = this.#isTrue(props.items.get('aria-hidden')) ? null : [];
        const shown = both(visible, hide ? this.conditions.of(hide, false) : []);
        if (tag === 'details') return both(shown, fold ? [fold] : []);
        return both(shown, open ? this.conditions.of(open, true) : []);
    }
    /** What has to be used to see the rest of `<details>`. */
    #fold(node: Element, props: BagValue, env: Env): Term | undefined {
        const summary = childrenOf(node).find(
            (child) => isElement(child) && tagOf(child) === 'summary'
        );
        const [first] = summary && !given(props, 'open') ? this.#text(summary, env) : [];
        const name = plain(first?.text ?? '');
        const need: Need = {
            kind: 'control',
            name: safeText(name, 80),
            value: null,
            negated: false,
        };
        return name === '' ? undefined : { kind: 'need', need };
    }
    #submit({ items }: BagValue): Trace {
        const [submit, action] = [items.get('onSubmit'), items.get('action')];
        const trace = submit ? this.tracer.of(submit) : emptyTrace();
        if (!action) return trace;
        const run = this.resolver.resolve(action);
        if (run.kind === 'function') return merge(trace, this.tracer.of(run));
        const address = addressOf(this.wordings.single(action) ?? '');
        if (address !== undefined && !submit) trace.opens.push(address);
        return trace;
    }
    #title(node: Element, { items }: BagValue, env: Env): string {
        const label = items.get('aria-label');
        const heading = childrenOf(node).find(
            (child) => isElement(child) && headings.test(tagOf(child))
        );
        const names = label ? this.wordings.of(label) : heading ? this.#text(heading, env) : [];
        const [first] = names;
        const title = plain(first?.text ?? '');
        return /[\p{L}\p{N}]/u.test(title.replaceAll(HOLE, '')) ? title : '';
    }
    /** The text of a label for the field that stands inside of it. */
    #remember(node: Element, tag: string, { items }: BagValue): Label | undefined {
        const children = items.get('children');
        const label = this.#label(children, node);
        if (!label) return undefined;
        const id = items.get('id');
        if (id) this.texts.set(this.wordings.identity(id), label);
        if (tag !== 'label') return undefined;
        const target = items.get('htmlFor') ?? items.get('for');
        if (target) this.labels.set(this.wordings.identity(target), label);
        return target ? undefined : label;
    }
    draw(node: Element, props: BagValue, ctx: Context): Sketch | undefined {
        const role = roleOf(tagOf(node), props, (value) => this.#read(value));
        return role ? this.#sketch(node, role, props, ctx) : undefined;
    }
    /** A control of a library, drawn from the attributes that such components usually have. */
    library(node: Element, tag: string, props: BagValue, ctx: Context): Sketch | undefined {
        const role = libraryRole(tag);
        return role ? this.#sketch(node, role, props, ctx) : undefined;
    }
    #sketch(node: Element, role: Role, props: BagValue, ctx: Context): Sketch | undefined {
        const enabled = this.#enabled(props, ctx);
        if (!enabled) return undefined;
        const trace = this.#trace(role, props, ctx);
        return {
            role,
            node,
            scope: ctx.scope,
            ...this.#names(node, role, props, ctx),
            region: ctx.region,
            shown: ctx.shown,
            enabled,
            rules: this.#rules(props),
            trace,
            opens: this.#opens(role, props, ctx) ?? trace.opens[0] ?? null,
            value: this.#read(props.items.get('value')) ?? null,
            choices: this.#listed(props),
        };
    }
    #names(node: Element, role: Role, { items }: BagValue, { label }: Context) {
        const text = (name: string) => this.#label(items.get(name), node);
        const identity = (name: string) => {
            const value = items.get(name);
            return value ? [this.wordings.identity(value)] : [];
        };
        // Fields are called what stands next to them, everything else what stands inside.
        const named = ['button', 'link', 'tab', 'other'].includes(role);
        const content = named ? (text('children') ?? text('value')) : text('label');
        return {
            own: text('aria-label') ?? content,
            naming: identity('aria-labelledby'),
            labels: identity('id'),
            wrapped: named ? undefined : label,
            last: text('title') ?? text('placeholder'),
        };
    }
    #enabled({ items }: BagValue, ctx: Context): Outcome {
        const flags = ['disabled', 'aria-disabled', 'isDisabled', 'readOnly'];
        let enabled: Outcome = ctx.enabled;
        for (const name of flags) {
            const value = items.get(name);
            if (value) enabled = both(enabled, this.conditions.of(value, false));
        }
        return enabled;
    }
    #trace(role: Role, { items }: BagValue, ctx: Context): Trace {
        const field = this.#read(items.get('name')) ?? this.#read(items.get('id'));
        let trace = emptyTrace();
        for (const name of handlers) {
            const handler = items.get(name);
            if (handler) trace = merge(trace, this.tracer.of(handler, field));
        }
        const type = this.#read(items.get('type')) ?? 'submit';
        const submits = role === 'button' && (type === 'submit' || type === 'image');
        return submits && ctx.form ? merge(trace, ctx.form.trace) : trace;
    }
    #opens(role: Role, { items }: BagValue, { base }: Context): string | undefined {
        const target = items.get('to') ?? items.get('href');
        if (role !== 'link' || !target) return undefined;
        const [first] = this.wordings.of(target);
        const text = first?.text ?? '';
        if (/^[\w{}][\w{}/-]*$/u.test(text) && base !== undefined) return joinPath(base, text);
        return addressOf(text);
    }
    #rules({ items }: BagValue): readonly string[] {
        const rules = limits.flatMap((name) => {
            const value = items.get(name) ?? items.get(name.toLowerCase());
            const text = value && this.wordings.single(value);
            return text === undefined || text === '' || text.includes(HOLE)
                ? []
                : [name.toLowerCase() + '=' + text];
        });
        return this.#isTrue(items.get('required')) ? ['required', ...rules] : rules;
    }
    /** `<Select options={[{ value, label }]} />` */
    #listed({ items }: BagValue): Choice[] {
        const options = items.get('options');
        return (options ? (this.resolver.items(options) ?? []) : []).map((option) => {
            const entries = this.resolver.entries(option);
            const own = this.#read(option) ?? '';
            const label = this.#read(entries.get('label') ?? entries.get('name')) ?? own;
            const value = entries.get('value') ?? entries.get('id');
            return { label: plain(label), value: this.#read(value) ?? own };
        });
    }
    /** An option that stands inside of a list. */
    choice(node: Element, props: BagValue): Choice {
        const { items } = props;
        const label = this.#label(items.get('children') ?? items.get('label'), node);
        const text = plain(label?.names[0]?.text ?? '');
        return { label: text, value: this.#read(items.get('value')) ?? text };
    }
}
