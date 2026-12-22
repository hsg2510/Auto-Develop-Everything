import ts from 'typescript';
import type { Resolver } from './resolver.js';
import { absent, bare, ownerOf, type BagValue, type Env, type Slot, type Value } from './values.js';

export type Element = ts.JsxElement | ts.JsxSelfClosingElement;
export function isElement(node: ts.Node): node is Element {
    return ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
}
export function openingOf(node: Element): ts.JsxOpeningLikeElement {
    return ts.isJsxElement(node) ? node.openingElement : node;
}
export function childrenOf(node: Element | ts.JsxFragment): readonly ts.JsxChild[] {
    if (ts.isJsxSelfClosingElement(node)) return [];
    return node.children.filter(
        (child) =>
            !(ts.isJsxText(child) && child.text.trim() === '') &&
            !(ts.isJsxExpression(child) && !child.expression)
    );
}
/** Name of a tag without the object that it belongs to, for example `Provider`. */
export function tagOf(node: Element): string {
    const { tagName } = openingOf(node);
    return ts.isPropertyAccessExpression(tagName) ? tagName.name.text : tagName.getText();
}
/** Elements of HTML, also when a library wraps them, such as `motion.button`. */
export function isIntrinsic(node: Element): boolean {
    return /^[a-z]/u.test(tagOf(node));
}

/** What an element gets: its attributes and everything between its tags. */
export function propsOf(node: Element, env: Env, resolver: Resolver): BagValue {
    const items = new Map<string, Value>();
    for (const item of openingOf(node).attributes.properties) {
        if (ts.isJsxSpreadAttribute(item)) {
            // Values that nobody knows are not a reason to believe in an attribute.
            const spread = resolver.entries({ kind: 'code', node: item.expression, env });
            for (const [name, value] of spread) items.set(name, value);
            continue;
        }
        const { initializer } = item;
        const value =
            initializer && ts.isJsxExpression(initializer) ? initializer.expression : initializer;
        items.set(item.name.getText(), {
            kind: 'code',
            node: value ?? ts.factory.createTrue(),
            env,
        });
    }
    const nodes = childrenOf(node);
    if (nodes.length > 0) items.set('children', { kind: 'slot', nodes, env, parent: node });
    return { kind: 'bag', items };
}

/**
 * Where a text is handed over: the use of a component, or an entry of a list. Undefined for a text
 * that stands in the element itself.
 */
function siteOf(node: ts.Node): ts.Node | undefined {
    let entry: ts.Node | undefined;
    for (let current = node; !ts.isSourceFile(current); current = current.parent) {
        if (isElement(current) || ts.isJsxFragment(current)) return entry;
        if (ts.isJsxAttribute(current)) return current.parent.parent;
        const listed = ts.isObjectLiteralExpression(current) || ts.isStringLiteralLike(current);
        if (listed && ts.isArrayLiteralExpression(current.parent)) entry = current;
    }
    return entry;
}
/**
 * The element that says what a control is called. Names that a component only passes on are written
 * where it is used.
 */
export function originOf(value: Value, resolver: Resolver, start: ts.Node): ts.Node {
    let origin = start;
    let current = value;
    for (let step = 0; step < 30; step++) {
        if (current.kind === 'slot') {
            origin = current.parent;
            const inner = innerOf(current, resolver);
            if (!inner) return origin;
            current = inner;
            continue;
        }
        if (current.kind !== 'code' || current.node.pos < 0) return origin;
        const site = siteOf(current.node);
        // A list in the file of the control is close enough to it.
        const near = site?.getSourceFile() === start.getSourceFile() && !isOpening(site);
        if (site && !near) origin = isOpening(site) ? elementOf(site) : site;
        const next = passed(current, resolver);
        if (!next) return origin;
        current = next;
    }
    return origin;
}
function isOpening(node: ts.Node | undefined): node is ts.JsxOpeningLikeElement {
    return node !== undefined && ts.isJsxOpeningLikeElement(node);
}
function elementOf(node: ts.JsxOpeningLikeElement): Element {
    return ts.isJsxOpeningElement(node) ? node.parent : node;
}
const controls = /^(?:input|select|textarea|svg|img)$/u;
/** The part that is read as a name: `<Icon /> {children}`. Undefined when the text stands here. */
function innerOf({ nodes, env }: Slot, resolver: Resolver): Value | undefined {
    for (const node of nodes) {
        if (ts.isJsxText(node)) return undefined;
        if (ts.isJsxExpression(node) && node.expression) {
            const space =
                ts.isStringLiteralLike(node.expression) && !/\S/u.test(node.expression.text);
            if (space) continue;
            return { kind: 'code', node: node.expression, env };
        }
        if (!isElement(node) || controls.test(tagOf(node))) continue;
        const children = propsOf(node, env, resolver).items.get('children');
        const inner = children?.kind === 'slot' ? innerOf(children, resolver) : children;
        if (inner) return inner;
    }
    return undefined;
}
/** The value that a component was given under this name. */
function passed(value: Value, resolver: Resolver): Value | undefined {
    if (value.kind !== 'code') return undefined;
    const node = bare(value.node);
    if (ts.isBinaryExpression(node)) return passed({ ...value, node: node.left }, resolver);
    if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return undefined;
    const next = resolver.step({ ...value, node });
    if (next.kind === 'slot') return next;
    const given = next.kind === 'code' && next.node.pos >= 0 && siteOf(next.node) !== undefined;
    return given ? next : undefined;
}

/** Name of the function or constant that contains a place. */
export function symbolAt(node: ts.Node): string | null {
    const owner = isNamed(node) ? node : ownerOf(node);
    if (!owner) return variableOf(node);
    if (isNamed(owner)) return owner.name.text;
    const variable = variableOf(owner);
    return variable ?? symbolAt(owner);
}
function isNamed(node: ts.Node): node is ts.Node & { readonly name: ts.Identifier } {
    const named =
        ts.isFunctionDeclaration(node) ||
        ts.isMethodDeclaration(node) ||
        ts.isFunctionExpression(node);
    return named && node.name !== undefined && ts.isIdentifier(node.name);
}
function variableOf(node: ts.Node): string | null {
    let current = node;
    while (!ts.isSourceFile(current)) {
        if (ts.isVariableDeclaration(current) && ts.isIdentifier(current.name))
            return current.name.text;
        const { parent } = current;
        if (current !== node && ownerOf(current) !== ownerOf(node)) return null;
        current = parent;
    }
    return null;
}
export function given(props: BagValue, name: string): Value | undefined {
    const value = props.items.get(name);
    return value === undefined || value === absent ? undefined : value;
}
