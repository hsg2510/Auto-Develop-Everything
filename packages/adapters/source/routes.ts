import ts from 'typescript';
import type { Need } from '@ade/contracts';
import { both, type Conditions, type Terms } from './conditions.js';
import { childrenOf, isElement, propsOf, tagOf } from './elements.js';
import type { Resolver } from './resolver.js';
import { calleeName, literalOf, type BagValue, type CodeValue, type Value } from './values.js';

/** One entry of a route table, whatever it is written as. */
export interface Entry {
    // Undefined for a layout without an address of its own.
    readonly path: string | undefined;
    readonly node: ts.Node;
    readonly content: Value | undefined;
    // The content is a component and not yet an element.
    readonly component: boolean;
    readonly children: readonly Entry[];
    readonly when: Terms;
    readonly needs: readonly Need[];
}
const containers = new Set(['Routes', 'Switch']);
export function isRouteTable(tag: string): boolean {
    return containers.has(tag);
}
export function joinPath(base: string, path: string | undefined): string {
    if (path === undefined || path === '') return base;
    const whole = path.startsWith('/') ? path : base.replace(/\/?\*?$/u, '') + '/' + path;
    const tidy = whole.replaceAll(/\/{2,}/gu, '/').replace(/(?<=.)\/$/u, '');
    return tidy.replaceAll(/\(.*?\)|\?(?=\/|$)/gu, '');
}
const elementKeys = ['element', 'render', 'page', 'view'];
const componentKeys = ['component', 'Component', 'lazy', 'page', 'screen', 'view'];
const needKeys: Readonly<Record<string, Need['kind']>> = {
    role: 'role',
    roles: 'role',
    requiredRole: 'role',
    requiredRoles: 'role',
    allowedRoles: 'role',
    permission: 'permission',
    permissions: 'permission',
    requiredPermission: 'permission',
    flag: 'flag',
    feature: 'flag',
    featureFlag: 'flag',
};
const sessionKeys = [
    'auth',
    'requiresAuth',
    'requireAuth',
    'protected',
    'private',
    'authenticated',
];

/** Reads route tables that are written as elements or as records. */
export class RouteReader {
    constructor(
        private readonly resolver: Resolver,
        private readonly conditions: Conditions
    ) {}

    /** `<Route path element>` below `<Routes>` */
    elements(value: Value, when: Terms = []): readonly Entry[] {
        const found = this.resolver.resolve(value);
        if (found.kind === 'slot')
            return found.nodes.flatMap((node) => {
                const inner = ts.isJsxExpression(node) ? node.expression : node;
                if (!inner || ts.isJsxText(inner)) return [];
                return this.elements({ kind: 'code', node: inner, env: found.env }, when);
            });
        if (found.kind !== 'code') return [];
        const { node, env } = found;
        if (ts.isJsxFragment(node))
            return this.elements(
                { kind: 'slot', nodes: childrenOf(node), env, parent: node },
                when
            );
        if (isElement(node)) {
            const props = propsOf(node, env, this.resolver);
            return tagOf(node) === 'Route' ? [this.#element(node, props, when)] : [];
        }
        if (ts.isCallExpression(node)) return this.#mapped(node, found, when);
        return this.#conditional(found, when);
    }
    #element(node: ts.Node, props: BagValue, when: Terms): Entry {
        const { items } = props;
        const nested = items.get('children');
        const children = nested ? this.elements(nested) : [];
        const element = items.get('element') ?? items.get('render');
        // Older routers take the page as content of the route.
        const inner = children.length === 0 ? nested : undefined;
        const component = items.get('component') ?? items.get('Component');
        const content = element ?? component ?? inner;
        return {
            path: this.#path(items),
            node,
            content,
            component: element === undefined && component !== undefined,
            children,
            when,
            needs: [],
        };
    }
    #path(items: ReadonlyMap<string, Value>): string | undefined {
        const path = items.get('path');
        return path && literalOf(this.resolver.resolve(path));
    }
    #conditional(value: CodeValue, when: Terms): readonly Entry[] {
        const { node, env } = value;
        const branch = (condition: ts.Expression, content: ts.Expression, holds: boolean) => {
            const all = both(
                when,
                this.conditions.of({ kind: 'code', node: condition, env }, holds)
            );
            return all ? this.elements({ kind: 'code', node: content, env }, all) : [];
        };
        if (ts.isConditionalExpression(node))
            return [
                ...branch(node.condition, node.whenTrue, true),
                ...branch(node.condition, node.whenFalse, false),
            ];
        const and =
            ts.isBinaryExpression(node) &&
            node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
        return and ? branch(node.left, node.right, true) : [];
    }
    /** `pages.map((page) => <Route path={page.path} element={page.element} />)` */
    #mapped(call: ts.CallExpression, { env }: CodeValue, when: Terms): readonly Entry[] {
        const { expression } = call;
        const [first] = call.arguments;
        if (!first || !ts.isPropertyAccessExpression(expression)) return [];
        if (!['map', 'flatMap'].includes(calleeName(call))) return [];
        const items = this.resolver.items({ kind: 'code', node: expression.expression, env }) ?? [];
        const make = this.resolver.of(first, env);
        if (make.kind !== 'function') return [];
        return items.flatMap((item) => {
            const made = this.resolver.result(make, [item]);
            return made ? this.elements(made, when) : [];
        });
    }

    /** `[{ path, element, children }]` */
    records(value: Value): readonly Entry[] {
        const items = this.resolver.items(value);
        if (items) return items.flatMap((item) => this.#record(item) ?? []);
        // `{ '/plans': PlansPage }`
        const entries = [...this.resolver.entries(value)];
        return entries.flatMap(([key, item]) =>
            key.startsWith('/') ? this.#keyed(key, item) : []
        );
    }
    #keyed(path: string, value: Value): readonly Entry[] {
        const found = this.resolver.resolve(value);
        const record = this.#record(found, path);
        if (record) return [record];
        const component = found.kind === 'function';
        if (!component && !(found.kind === 'code' && isElement(found.node))) return [];
        const node = value.kind === 'code' ? value.node : found.node;
        return [{ path, node, content: found, component, children: [], when: [], needs: [] }];
    }
    #record(value: Value, key?: string): Entry | undefined {
        const found = this.resolver.resolve(value);
        if (found.kind !== 'code' || !ts.isObjectLiteralExpression(found.node)) return undefined;
        const items = this.resolver.entries(found);
        const nested = items.get('children') ?? items.get('routes');
        const children = nested ? this.records(nested) : [];
        const content = this.#content(items);
        const { content: page, component = false } = content ?? {};
        const path = this.#path(items) ?? key;
        if (!content && children.length === 0) return undefined;
        if (path === undefined && children.length === 0 && !items.has('index')) return undefined;
        const needs = needsOf(items, this.resolver, this.conditions);
        return { path, node: found.node, content: page, component, children, when: [], needs };
    }
    #content(items: ReadonlyMap<string, Value>): Pick<Entry, 'content' | 'component'> | undefined {
        for (const key of elementKeys) {
            const value = items.get(key);
            const found = value && this.resolver.resolve(value);
            if (found?.kind === 'code' && isElement(found.node))
                return { content: found, component: false };
        }
        for (const key of [...componentKeys, 'render']) {
            const value = items.get(key);
            const found = value && this.resolver.resolve(value);
            if (found?.kind === 'function') return { content: found, component: true };
        }
        return undefined;
    }
}
/** Rights that an entry of a table names, such as `roles: ['admin']`. */
export function needsOf(
    items: ReadonlyMap<string, Value>,
    resolver: Resolver,
    conditions: Conditions
): readonly Need[] {
    const found = [...items].flatMap(([key, value]): Need[] => {
        const kind = needKeys[key];
        if (!kind) return [];
        const list = resolver.items(value) ?? [value];
        const names = list.flatMap((item) => literalOf(resolver.resolve(item)) ?? []);
        const name = names.join(' | ');
        return name === '' ? [] : [{ kind, name, value: null, negated: false }];
    });
    const session = sessionKeys.some((key) => {
        const value = items.get(key);
        return value !== undefined && conditions.of(value, false) === null;
    });
    const need: Need = { kind: 'session', name: 'user', value: null, negated: false };
    return session ? [...found, need] : found;
}
