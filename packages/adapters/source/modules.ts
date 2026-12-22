import ts from 'typescript';
import type { Code } from './program.js';
import { bare, Env, keyOf, nowhere, ownerOf, type Value } from './values.js';

function importIn(node: ts.Node): ts.CallExpression | undefined {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
        return node;
    return ts.forEachChild(node, (child) => importIn(child));
}
/** `import('./x').then((m) => ({ default: m.Page }))` */
function chosenIn(node: ts.Node): string | undefined {
    if (ts.isPropertyAssignment(node) && keyOf(node.name) === 'default') {
        const { initializer } = node;
        return ts.isPropertyAccessExpression(initializer) ? initializer.name.text : undefined;
    }
    return ts.forEachChild(node, (child) => chosenIn(child));
}
/** Other files that code refers to in ways that are not a plain import of a name. */
export class Loader {
    constructor(private readonly code: Code) {}
    /** What `lazy(() => import('./page'))` stands for: whatever the file exports by default. */
    exported(node: ts.Node): ts.Symbol | undefined {
        const [address] = importIn(node)?.arguments ?? [];
        const module = address && this.code.checker.getSymbolAtLocation(address);
        const list = module && this.code.checker.getExportsOfModule(module);
        const wanted = chosenIn(node) ?? 'default';
        const found = list?.find(({ name }) => name === wanted);
        if (!found || (found.flags & ts.SymbolFlags.Alias) === 0) return found;
        return this.code.checker.getAliasedSymbol(found);
    }
    json(file: ts.SourceFile): Value | undefined {
        const [statement] = file.fileName.endsWith('.json') ? file.statements : [];
        if (!statement || !ts.isExpressionStatement(statement)) return undefined;
        return { kind: 'code', node: bare(statement.expression), env: nowhere };
    }
    /** `import * as api from './api'` */
    isNamespace(node: ts.Identifier): boolean {
        const [declaration] = this.code.checker.getSymbolAtLocation(node)?.declarations ?? [];
        return declaration !== undefined && ts.isNamespaceImport(declaration);
    }
}

/** Values that a component hands to everything below it. */
export class Providers {
    readonly #known = new Map<ts.Symbol, Value | undefined>();
    #elements: ReadonlyMap<ts.Symbol, readonly ts.JsxOpeningLikeElement[]> | undefined;
    constructor(private readonly code: Code) {}
    /** The value of a context when one place in the project provides it. */
    of(context: ts.Expression): Value | undefined {
        const symbol = this.code.symbolOf(bare(context));
        if (!symbol) return undefined;
        if (!this.#known.has(symbol)) this.#known.set(symbol, this.#find(symbol));
        return this.#known.get(symbol);
    }
    #find(symbol: ts.Symbol): Value | undefined {
        this.#elements ??= this.#collect();
        const [only, ...others] = this.#elements.get(symbol) ?? [];
        if (!only || others.length > 0) return undefined;
        const value = attributeNode(only, 'value');
        const owner = ownerOf(only);
        return value && { kind: 'code', node: value, env: new Env(nowhere, owner) };
    }
    #collect(): ReadonlyMap<ts.Symbol, readonly ts.JsxOpeningLikeElement[]> {
        const found = new Map<ts.Symbol, ts.JsxOpeningLikeElement[]>();
        const opening = (node: ts.Node): node is ts.JsxOpeningLikeElement =>
            ts.isJsxOpeningLikeElement(node);
        for (const element of this.code.all(this.code.files, opening)) {
            if (!attributeNode(element, 'value')) continue;
            const { tagName } = element;
            const name = ts.isPropertyAccessExpression(tagName) ? tagName.expression : tagName;
            const symbol = this.code.symbolOf(name);
            if (symbol) found.set(symbol, [...(found.get(symbol) ?? []), element]);
        }
        return found;
    }
}
export function attributeNode(
    { attributes }: ts.JsxOpeningLikeElement,
    name: string
): ts.Expression | undefined {
    for (const item of attributes.properties) {
        if (!ts.isJsxAttribute(item) || item.name.getText() !== name) continue;
        const { initializer } = item;
        if (!initializer) return undefined;
        return ts.isJsxExpression(initializer) ? initializer.expression : initializer;
    }
    return undefined;
}
