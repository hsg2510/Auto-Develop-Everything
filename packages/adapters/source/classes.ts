import ts from 'typescript';
import type { Code } from './program.js';
import { Env, keyOf, nowhere, type Value } from './values.js';

function classOf(node: ts.Node): ts.ClassLikeDeclaration | undefined {
    if (ts.isClassLike(node)) return node;
    return ts.isSourceFile(node) ? undefined : classOf(node.parent);
}
/** Members of the classes of a project, such as those of a client for its own server. */
export class ClassReader {
    readonly #instances = new Map<ts.Node, Env>();
    constructor(private readonly code: Code) {}

    member(node: ts.NewExpression, env: Env, name: string): Value | undefined {
        const symbol = ts.isIdentifier(node.expression)
            ? this.code.symbolOf(node.expression)
            : undefined;
        const declaration = symbol?.declarations?.find((item) => ts.isClassLike(item));
        if (!declaration) return undefined;
        const instance = this.#instance(node, declaration, env);
        return this.#find(declaration, instance, name);
    }
    /** `Input.text(value)` */
    shared(node: ts.Expression, name: string): Value | undefined {
        const symbol = ts.isIdentifier(node) ? this.code.symbolOf(node) : undefined;
        const declaration = symbol?.declarations?.find((item) => ts.isClassLike(item));
        return declaration && this.#find(declaration, nowhere, name);
    }
    /** `this.name` */
    own({ name }: ts.PropertyAccessExpression, env: Env): Value | undefined {
        const declaration = classOf(name);
        return declaration && this.#find(declaration, env, name.text);
    }
    #instance(node: ts.NewExpression, declaration: ts.ClassLikeDeclaration, env: Env): Env {
        const known = this.#instances.get(node);
        if (known) return known;
        const start = declaration.members.find((item) => ts.isConstructorDeclaration(item));
        const made = new Env(nowhere, start);
        for (const [index, parameter] of (start?.parameters ?? []).entries()) {
            const given = node.arguments?.[index];
            const value = given ?? parameter.initializer;
            if (value && ts.isIdentifier(parameter.name))
                made.set(this.code.symbolOf(parameter.name), {
                    kind: 'code',
                    node: value,
                    env: given ? env : made,
                });
        }
        this.#instances.set(node, made);
        return made;
    }
    #find(declaration: ts.ClassLikeDeclaration, env: Env, name: string): Value | undefined {
        for (const item of declaration.members) {
            if (ts.isConstructorDeclaration(item)) {
                const value = this.#assigned(item, env, name);
                if (value) return value;
            } else if (keyOf(item.name) !== name) continue;
            else if (ts.isMethodDeclaration(item)) return { kind: 'function', node: item, env };
            else if (ts.isPropertyDeclaration(item) && item.initializer)
                return { kind: 'code', node: item.initializer, env };
        }
        return undefined;
    }
    /** `constructor(private readonly base)` and `this.base = base` */
    #assigned(node: ts.ConstructorDeclaration, env: Env, name: string): Value | undefined {
        const parameter = node.parameters.find((item) => keyOf(item.name) === name);
        const symbol = parameter && this.code.symbolOf(parameter.name);
        if (symbol && parameter.modifiers !== undefined) return env.get(symbol);
        for (const statement of node.body?.statements ?? []) {
            if (!ts.isExpressionStatement(statement)) continue;
            const { expression } = statement;
            if (!ts.isBinaryExpression(expression)) continue;
            const { left, right } = expression;
            if (ts.isPropertyAccessExpression(left) && left.name.text === name)
                return { kind: 'code', node: right, env };
        }
        return undefined;
    }
}
