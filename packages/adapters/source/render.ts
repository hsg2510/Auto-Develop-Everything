import ts from 'typescript';
import {
    blockOf,
    both,
    type Conditions,
    type Outcome,
    type Term,
    type Terms,
} from './conditions.js';
import { Scope, type Sketch } from './controls.js';
import type { Context, Leaf } from './context.js';
import { Drawer } from './drawer.js';
import {
    childrenOf,
    given,
    isElement,
    isIntrinsic,
    openingOf,
    propsOf,
    tagOf,
    type Element,
} from './elements.js';
import type { Resolver } from './resolver.js';
import { isRouteTable, joinPath, RouteReader, type Entry } from './routes.js';
import { addressOf } from './trace.js';
import {
    bare,
    calleeName,
    isFunction,
    returnsOf,
    text,
    type BagValue,
    type CodeValue,
    type FunctionValue,
    type Slot,
    type Value,
} from './values.js';

const MAX_STACK = 60;
const MAX_CONTROLS = 5000;
const fallback =
    /forbidden|denied|unauthori[sz]ed|log-?in|sign-?in|not-?found|loading|spinner|skeleton|error|fallback|redirect|navigate|empty|locked/iu;
const redirects = new Set(['Navigate', 'Redirect']);

/** Walks through the components of a project as if they were shown, along every branch. */
export class Renderer {
    readonly sketches: Sketch[] = [];
    readonly leaves: Leaf[] = [];
    readonly redirects: string[] = [];
    readonly drawer: Drawer;
    readonly #routes: RouteReader;
    readonly #inside = new WeakMap<Slot, Leaf>();
    constructor(
        private readonly resolver: Resolver,
        private readonly conditions: Conditions
    ) {
        this.drawer = new Drawer(resolver, conditions);
        this.#routes = new RouteReader(resolver, conditions);
    }

    visit(value: Value, ctx: Context): void {
        if (this.sketches.length > MAX_CONTROLS || ctx.stack.length > MAX_STACK) return;
        const found = this.resolver.resolve(value);
        if (found.kind === 'slot') this.#slot(found, ctx);
        if (found.kind === 'code') this.#code(found, { ...ctx, env: found.env });
    }
    #slot(slot: Slot, ctx: Context): void {
        if (slot.nodes.length === 0) {
            ctx.outlet?.(ctx);
            return;
        }
        const leaf = this.#inside.get(slot) ?? ctx.leaf;
        this.#children(slot.nodes, { ...ctx, env: slot.env, leaf });
    }
    #children(nodes: readonly ts.JsxChild[], ctx: Context): void {
        for (const node of nodes) {
            const inner = ts.isJsxExpression(node) ? node.expression : node;
            if (inner && !ts.isJsxText(inner))
                this.visit({ kind: 'code', node: inner, env: ctx.env }, ctx);
        }
    }
    /** The context below a condition. Undefined when the condition can never be met. */
    #under(ctx: Context, needed: Outcome): Context | undefined {
        if (!needed) return undefined;
        const pages = needed.flatMap((term) => pagesOf(term));
        const shown = [...ctx.shown, ...needed.filter((term) => pagesOf(term).length === 0)];
        const [base] = pages;
        const node = ctx.stack.at(-1);
        if (base === undefined || ctx.base !== undefined || !node) return { ...ctx, shown };
        // The project chooses its pages by hand: `path === '/plans' && <Plans />`.
        const scope = new Scope(ctx.scope);
        const guards = {};
        for (const path of pages) scope.add(path);
        const [leaf] = pages.map((path) => this.#leaf({ path, node, needs: [], guards }));
        return { ...ctx, shown, scope, base, leaf };
    }
    #leaf(leaf: Leaf): Leaf {
        this.leaves.push(leaf);
        return leaf;
    }

    #code({ node, env }: CodeValue, ctx: Context): void {
        const code = (inner: ts.Expression): CodeValue => ({ kind: 'code', node: inner, env });
        if (isElement(node)) this.#element(node, ctx);
        else if (ts.isJsxFragment(node)) this.#fragment(node, ctx);
        else if (ts.isConditionalExpression(node)) {
            const { condition, whenTrue, whenFalse } = node;
            const main = isFallback(whenTrue) ? whenFalse : whenTrue;
            for (const branch of [whenTrue, whenFalse]) {
                const needed = this.conditions.of(code(condition), branch === whenTrue);
                const leaf = branch === main ? ctx.leaf : undefined;
                const inner = this.#under({ ...ctx, leaf }, needed);
                if (inner) this.visit(code(branch), inner);
            }
        } else if (ts.isBinaryExpression(node)) this.#either(node, ctx);
        else if (ts.isArrayLiteralExpression(node))
            for (const item of node.elements) this.visit(code(item), ctx);
        else if (ts.isCallExpression(node)) this.#call(node, ctx);
    }
    #fragment(node: ts.JsxFragment, ctx: Context): void {
        const nodes = childrenOf(node);
        if (nodes.length > 1) settle(ctx);
        this.#children(nodes, nodes.length > 1 ? { ...ctx, leaf: undefined } : ctx);
    }
    #either({ left, operatorToken, right }: ts.BinaryExpression, ctx: Context): void {
        const condition: Value = { kind: 'code', node: left, env: ctx.env };
        const and = operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
        if (!and) this.visit(condition, ctx);
        const inner = this.#under(ctx, this.conditions.of(condition, and));
        if (inner) this.visit({ kind: 'code', node: right, env: ctx.env }, inner);
    }
    #call(call: ts.CallExpression, ctx: Context): void {
        const name = calleeName(call);
        const { env } = ctx;
        const callee = bare(call.expression);
        const [first, second] = this.resolver.arguments(call, env);
        if (name === 'useOutlet') ctx.outlet?.(ctx);
        else if (name === 'useRoutes' && first) this.table(this.#routes.records(first), ctx);
        else if (['createPortal', 'cloneElement'].includes(name) && first) this.visit(first, ctx);
        else if (
            /^(?:map|flatMap)$/u.test(name) &&
            ts.isPropertyAccessExpression(callee) &&
            first
        ) {
            if (second && callee.expression.getText().endsWith('Children')) this.visit(first, ctx);
            else this.#list({ kind: 'code', node: callee.expression, env }, first, ctx);
        } else {
            const run = this.resolver.function(call, env);
            if (run) this.#function(run.called, run.values, ctx);
        }
    }
    /** `plans.map((plan) => <PlanCard plan={plan} />)` */
    #list(list: Value, make: Value, ctx: Context): void {
        const each = this.resolver.resolve(make);
        if (each.kind !== 'function') return;
        const items = this.#items(list);
        if (!items) {
            // The first record has to exist before anything can be done with it.
            const inner = this.#under(ctx, this.conditions.of(list, true));
            if (inner) this.#function(each, [], inner);
            return;
        }
        for (const [index, { item, when }] of items.entries()) {
            const inner = this.#under(ctx, when);
            if (inner) this.#function(each, [item, text(String(index))], inner);
        }
    }
    #items(
        list: Value
    ): readonly { readonly item: Value; readonly when: Terms | null }[] | undefined {
        const items = this.resolver.items(list);
        if (items) return items.map((item) => ({ item, when: [] }));
        const found = this.resolver.resolve(list);
        const node = found.kind === 'code' ? found.node : undefined;
        if (found.kind !== 'code' || !node || !ts.isCallExpression(node)) return undefined;
        const callee = bare(node.expression);
        const [test] = this.resolver.arguments(node, found.env);
        if (calleeName(node) !== 'filter' || !ts.isPropertyAccessExpression(callee) || !test)
            return undefined;
        const from = this.#items({ kind: 'code', node: callee.expression, env: found.env });
        return from?.map(({ item, when }) => ({
            item,
            when: both(when, this.conditions.test(test, item)),
        }));
    }

    /** Everything that a component or a helper can return, each with what leads there. */
    #function(called: FunctionValue, values: readonly Value[], ctx: Context): void {
        const { node } = called;
        const { body } = node;
        if (!body || ctx.stack.filter((item) => item === node).length > 1) return;
        const env = this.resolver.bind(called, values);
        const inner = { ...ctx, env, stack: [...ctx.stack, node] };
        if (!ts.isBlock(body)) {
            this.visit({ kind: 'code', node: body, env }, inner);
            return;
        }
        const returns = returnsOf(body);
        const main = returns.findLast(
            ({ expression }) => expression !== undefined && !isFallback(expression)
        );
        this.#statements(body.statements, inner, main);
    }
    #statements(
        statements: readonly ts.Statement[],
        ctx: Context,
        main: ts.ReturnStatement | undefined
    ): boolean {
        const [first, ...rest] = statements;
        if (!first) return false;
        if (ts.isReturnStatement(first)) {
            const leaf = first === main ? ctx.leaf : undefined;
            if (first.expression)
                this.visit(
                    { kind: 'code', node: first.expression, env: ctx.env },
                    { ...ctx, leaf }
                );
            return true;
        }
        if (ts.isThrowStatement(first)) return true;
        if (ts.isExpressionStatement(first)) this.#effect(first.expression, ctx);
        if (ts.isIfStatement(first)) return this.#branch(first, rest, ctx, main);
        if (ts.isSwitchStatement(first)) this.#switch(first, ctx, main);
        return this.#statements(rest, ctx, main);
    }
    #branch(
        { expression, thenStatement, elseStatement }: ts.IfStatement,
        rest: readonly ts.Statement[],
        ctx: Context,
        main: ts.ReturnStatement | undefined
    ): boolean {
        const condition: Value = { kind: 'code', node: expression, env: ctx.env };
        const met = this.#under(ctx, this.conditions.of(condition, true));
        const ended = met !== undefined && this.#statements(blockOf(thenStatement), met, main);
        const other = elseStatement ? blockOf(elseStatement) : [];
        const unmet = this.#under(ctx, this.conditions.of(condition, false));
        // Whatever follows a branch that ends is only reached when its condition is not met.
        if (ended) return !unmet || this.#statements([...other, ...rest], unmet, main);
        if (unmet) this.#statements(other, unmet, main);
        return this.#statements(rest, ctx, main);
    }
    #switch(node: ts.SwitchStatement, ctx: Context, main: ts.ReturnStatement | undefined): void {
        const value: Value = { kind: 'code', node: node.expression, env: ctx.env };
        const pending: Value[] = [];
        for (const clause of node.caseBlock.clauses) {
            if (ts.isCaseClause(clause))
                pending.push({ kind: 'code', node: clause.expression, env: ctx.env });
            if (clause.statements.length === 0) continue;
            const labels = pending.splice(0);
            const needed = ts.isCaseClause(clause) ? this.conditions.among(value, labels) : [];
            const statements = clause.statements.flatMap((item) => blockOf(item));
            const inner = this.#under(ctx, needed);
            if (inner) this.#statements(statements, inner, main);
        }
    }
    /** `useEffect(() => { if (!user) navigate('/login') })` */
    #effect(node: ts.Expression, { env }: Context): void {
        if (!ts.isCallExpression(node) || !/^use(?:Layout)?Effect$/u.test(calleeName(node))) return;
        const [first] = this.resolver.arguments(node, env);
        if (first) this.redirects.push(...this.drawer.tracer.of(first).opens);
    }

    #element(node: Element, ctx: Context): void {
        const tag = tagOf(node);
        const props = propsOf(node, ctx.env, this.resolver);
        const children = given(props, 'children');
        if (redirects.has(tag)) this.#redirect(props);
        else if (tag === 'Outlet') ctx.outlet?.(ctx);
        else if (isRouteTable(tag) && children) this.table(this.#routes.elements(children), ctx);
        else if (tag === 'RouterProvider') this.#router(props, ctx);
        else if (isIntrinsic(node)) this.#intrinsic(node, props, ctx);
        else this.#component(node, tag, props, ctx);
    }
    #redirect({ items }: BagValue): void {
        const to = items.get('to') ?? items.get('href');
        for (const { text: target } of to ? this.drawer.wordings.of(to) : []) {
            const address = addressOf(target);
            if (address !== undefined) this.redirects.push(address);
        }
    }
    #component(node: Element, tag: string, props: BagValue, ctx: Context): void {
        const { tagName } = openingOf(node);
        const known = ts.isIdentifier(tagName) || ts.isPropertyAccessExpression(tagName);
        const component = known ? this.resolver.of(tagName, ctx.env) : undefined;
        const { items } = props;
        const link = /^(?:Nav)?Link$/u.test(tag) && (items.has('to') || items.has('href'));
        if (component?.kind === 'function' && !link) {
            this.#own(component, props, ctx);
            return;
        }
        if (ctx.choices && /(?:Option|Item)$/u.test(tag)) {
            ctx.choices.push(this.drawer.choice(node, props));
            return;
        }
        const sketch = this.drawer.library(node, tag, props, ctx);
        if (sketch) this.#add(sketch, props, ctx);
        else
            for (const [name, value] of items)
                if (name !== 'fallback' && name !== 'value') this.#shown(value, ctx);
    }
    /** A component of the project. The page goes on in what it surrounds. */
    #own(component: FunctionValue, props: BagValue, ctx: Context): void {
        const children = props.items.get('children');
        const leaf = children?.kind === 'slot' && wraps(children) ? ctx.leaf : undefined;
        if (children?.kind === 'slot' && leaf) this.#inside.set(children, leaf);
        this.#function(component, [props], leaf ? { ...ctx, leaf: undefined } : ctx);
        // A component that does not show its children leaves the page without a guard.
        settle({ ...ctx, leaf });
    }
    #add(sketch: Sketch, props: BagValue, ctx: Context): void {
        settle(ctx);
        this.sketches.push(sketch);
        const children = props.items.get('children');
        // Only the options of a list are of interest. A button contains no other controls.
        if (children && sketch.role === 'combobox')
            this.visit(children, { ...ctx, leaf: undefined, choices: sketch.choices });
    }
    /** Elements that a component of a library gets are taken as shown. */
    #shown(value: Value, ctx: Context): void {
        const found = this.resolver.resolve(value);
        const element =
            found.kind === 'code' && (isElement(found.node) || ts.isJsxFragment(found.node));
        if (found.kind === 'slot' || element) this.visit(found, ctx);
    }
    #intrinsic(node: Element, props: BagValue, ctx: Context): void {
        settle(ctx);
        if (ctx.choices && tagOf(node) === 'option') {
            ctx.choices.push(this.drawer.choice(node, props));
            return;
        }
        const inner = this.drawer.enter(node, props, { ...ctx, leaf: undefined });
        const { hidden } = inner;
        const drawn = this.drawer.draw(node, props, inner.ctx);
        const shown = this.#under(inner.ctx, hidden);
        const children = props.items.get('children');
        if (shown && drawn) this.#add({ ...drawn, shown: shown.shown }, props, shown);
        else if (shown && children) this.visit(children, shown);
    }

    #router({ items }: BagValue, ctx: Context): void {
        const router = this.resolver.resolve(
            items.get('router') ?? items.get('routes') ?? text('')
        );
        const call =
            router.kind === 'code' && ts.isCallExpression(router.node) ? router.node : undefined;
        const [first] =
            call && router.kind === 'code' ? this.resolver.arguments(call, router.env) : [router];
        if (!first) return;
        const records = this.#routes.records(first);
        if (records.length > 0) {
            this.table(records, ctx);
            return;
        }
        // `createRoutesFromElements(<Route … />)`
        const made = this.resolver.resolve(first);
        const inner = made.kind === 'code' && ts.isCallExpression(made.node) ? made : undefined;
        const [elements] =
            inner && ts.isCallExpression(inner.node)
                ? this.resolver.arguments(inner.node, inner.env)
                : [first];
        if (elements) this.table(this.#routes.elements(elements), ctx);
    }
    /** Shows every page of a table in its place. */
    table(entries: readonly Entry[], ctx: Context): void {
        for (const entry of entries) {
            const inner = this.#under(ctx, entry.when);
            if (inner) this.#entry(entry, inner);
        }
    }
    #entry(entry: Entry, ctx: Context): void {
        const { content, children, component, node } = entry;
        const base = joinPath(ctx.base ?? '', entry.path);
        const path = base === '' ? '/' : base;
        const scope = new Scope(ctx.scope);
        if (children.length > 0) {
            const outlet = (inner: Context) => {
                this.table(children, { ...inner, base: path, leaf: undefined });
            };
            const layout = { ...ctx, scope, base: path, outlet };
            if (content) this.#content(content, component, layout);
            else outlet(layout);
            return;
        }
        if (!content) return;
        if (this.#isRedirect(content)) {
            this.visit(content, ctx);
            return;
        }
        scope.add(path);
        const leaf = this.#leaf({ path, node, needs: entry.needs, guards: {} });
        const inner = { ...ctx, scope, base: path, leaf };
        this.#content(content, component, inner);
        settle(inner);
    }
    #content(content: Value, component: boolean, ctx: Context): void {
        const found = this.resolver.resolve(content);
        const called = component || found.kind === 'function';
        if (called && found.kind === 'function')
            this.#function(found, [{ kind: 'bag', items: surrounded(found, ctx) }], ctx);
        else this.visit(found, ctx);
    }
    #isRedirect(content: Value): boolean {
        const { kind, ...rest } = this.resolver.resolve(content);
        return (
            kind === 'code' &&
            'node' in rest &&
            isElement(rest.node) &&
            redirects.has(tagOf(rest.node))
        );
    }
}
/** Frameworks hand a layout the page that it surrounds as its children. */
function surrounded({ node, env }: FunctionValue, { outlet }: Context): ReadonlyMap<string, Value> {
    if (!outlet) return new Map();
    return new Map([['children', { kind: 'slot', nodes: [], env, parent: node }]]);
}
/** The content of the page begins here, so its guards are known. */
function settle({ leaf, shown }: Context): void {
    if (leaf) leaf.guards.terms ??= shown;
}
function wraps({ nodes }: Slot): boolean {
    return nodes.some((node) => !ts.isJsxText(node));
}
function pagesOf(term: Term): readonly string[] {
    if (term.kind === 'page') return [term.path];
    if (term.kind !== 'any') return [];
    const options = term.options.map((option) => option.flatMap((inner) => pagesOf(inner)));
    return options.every((pages) => pages.length > 0) ? options.flat() : [];
}
function isFallback(node: ts.Expression): boolean {
    const inner = bare(node);
    if (isElement(inner)) return fallback.test(tagOf(inner));
    if (isFunction(inner)) return false;
    return inner.kind === ts.SyntaxKind.NullKeyword || inner.kind === ts.SyntaxKind.FalseKeyword;
}
