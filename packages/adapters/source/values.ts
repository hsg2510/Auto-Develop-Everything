import ts from 'typescript';

export type FunctionNode =
    | ts.FunctionDeclaration
    | ts.FunctionExpression
    | ts.ArrowFunction
    | ts.MethodDeclaration;
/** Part of a page that a component receives between its tags. */
export interface Slot {
    readonly kind: 'slot';
    // Empty when it is the page that a layout surrounds.
    readonly nodes: readonly ts.JsxChild[];
    readonly env: Env;
    readonly parent: ts.Node;
}
export interface CodeValue {
    readonly kind: 'code';
    readonly node: ts.Expression;
    readonly env: Env;
}
export interface FunctionValue {
    readonly kind: 'function';
    readonly node: FunctionNode;
    readonly env: Env;
}
/** What a component keeps between two renderings. */
export interface StateValue {
    readonly kind: 'state';
    readonly key: string;
    readonly name: string;
    readonly path: readonly string[];
    readonly initial: Value | undefined;
}
export interface SetterValue {
    readonly kind: 'setter';
    readonly state: StateValue;
    // Present when the state changes through a reducer.
    readonly reducer?: Value;
}
export interface BagValue {
    readonly kind: 'bag';
    readonly items: ReadonlyMap<string, Value>;
}
/** Something that is only known at run time, with the names that lead to it. */
export interface OpenValue {
    readonly kind: 'open';
    readonly names: readonly string[];
}
export type Value =
    | Slot
    | CodeValue
    | FunctionValue
    | StateValue
    | SetterValue
    | BagValue
    | OpenValue
    | { readonly kind: 'absent' };
export const absent: Value = { kind: 'absent' };
export function open(...names: readonly string[]): OpenValue {
    return { kind: 'open', names };
}

let instances = 0;
/** Values of the parameters of one call. Everything else is found through its declaration. */
export class Env {
    readonly id = ++instances;
    readonly #values = new Map<ts.Symbol, Value>();
    constructor(
        readonly parent?: Env,
        readonly owner?: ts.Node
    ) {}
    set(symbol: ts.Symbol | undefined, value: Value): void {
        if (symbol) this.#values.set(symbol, value);
    }
    get(symbol: ts.Symbol): Value | undefined {
        return this.#values.get(symbol) ?? this.parent?.get(symbol);
    }
    /** The call of the function that contains a declaration. */
    within(owner: ts.Node): Env | undefined {
        return this.owner === owner ? this : this.parent?.within(owner);
    }
}
export const nowhere = new Env();

export function isFunction(node: ts.Node | undefined): node is FunctionNode {
    return (
        node !== undefined &&
        (ts.isFunctionDeclaration(node) ||
            ts.isFunctionExpression(node) ||
            ts.isArrowFunction(node) ||
            ts.isMethodDeclaration(node))
    );
}
export function ownerOf(node: ts.Node): ts.Node | undefined {
    const { parent } = node;
    if (ts.isSourceFile(node)) return undefined;
    return isFunction(parent) || ts.isConstructorDeclaration(parent) ? parent : ownerOf(parent);
}
export function bare(node: ts.Expression): ts.Expression {
    let inner = node;
    while (
        ts.isParenthesizedExpression(inner) ||
        ts.isAsExpression(inner) ||
        ts.isSatisfiesExpression(inner) ||
        ts.isNonNullExpression(inner) ||
        ts.isAwaitExpression(inner)
    )
        inner = inner.expression;
    return inner;
}
export function keyOf(name: ts.PropertyName | ts.BindingName | undefined): string | undefined {
    if (name === undefined) return undefined;
    if (ts.isPrivateIdentifier(name)) return name.text;
    if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))
        return name.text;
    return undefined;
}
/** Name of the function in a call, without the object that it belongs to. */
export function calleeName(call: ts.CallExpression): string {
    const callee = bare(call.expression);
    if (ts.isIdentifier(callee)) return callee.text;
    return ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
}
/** Identifiers of an expression in reading order. Literals are left out, they may be private. */
export function namesIn(node: ts.Node): readonly string[] {
    if (ts.isIdentifier(node)) return [node.text];
    if (isFunction(node)) return [];
    // `useSession()` stands for the session.
    const hook = ts.isCallExpression(node)
        ? /^use([A-Z]\w*)$/u.exec(calleeName(node))?.[1]
        : undefined;
    if (hook !== undefined) return [hook.charAt(0).toLowerCase() + hook.slice(1)];
    const names: string[] = [];
    ts.forEachChild(node, (child) => {
        names.push(...namesIn(child));
    });
    return names.slice(0, 8);
}
export function namesOf(value: Value): readonly string[] {
    if (value.kind === 'open') return value.names;
    if (value.kind === 'state') return [value.name, ...value.path];
    return value.kind === 'code' ? namesIn(value.node) : [];
}
/** Return statements of a function without those of the functions inside of it. */
export function returnsOf(body: ts.Node): readonly ts.ReturnStatement[] {
    const found: ts.ReturnStatement[] = [];
    ts.forEachChild(body, (child) => {
        if (ts.isReturnStatement(child)) found.push(child);
        else if (!isFunction(child)) found.push(...returnsOf(child));
    });
    return found;
}
/** The text or number that a value is written as. */
export function literalOf(value: Value): string | undefined {
    if (value.kind !== 'code') return undefined;
    const { node } = value;
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return node.text;
    const negative = ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand);
    return negative && node.operator === ts.SyntaxKind.MinusToken
        ? '-' + node.operand.text
        : undefined;
}
export function text(value: string): CodeValue {
    return { kind: 'code', node: ts.factory.createStringLiteral(value), env: nowhere };
}
/** Several values in order, such as an entry of a record or the last parameters of a call. */
export function listOf(values: readonly Value[]): BagValue {
    return { kind: 'bag', items: new Map(values.map((value, index) => [String(index), value])) };
}
