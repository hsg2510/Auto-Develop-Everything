import ts from 'typescript';
import { blockOf } from './conditions.js';
import type { Block, Offer } from './handlers.js';
import type { Resolver } from './resolver.js';
import { bare, isFunction, literalOf, namesOf, nowhere, type Env, type Value } from './values.js';
import { isPageName } from './vocabulary.js';
import type { Wordings } from './wording.js';

const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
export function isVerb(name: string): boolean {
    return (
        methods.has(name.toUpperCase()) &&
        (name === name.toLowerCase() || name === name.toUpperCase())
    );
}
/** `^\/api\/plans\/([^/]+)$` as an address. Undefined for patterns that are more than that. */
export function pathOfRegex(source: string): string | undefined {
    const inner = source.replace(/^\/\^?/u, '').replace(/\$?\/[a-z]*$/u, '');
    const path = inner
        .replaceAll(String.raw`\/`, '/')
        .replaceAll(
            /\((?:\?<(\w+)>)?(?:\[[^\]]*\]|\\[dw])[+*]?(?:\{[\d,]+\})?\)/gu,
            (_, name?: string) => ':' + (name ?? 'id')
        )
        .replace(/\/\?$/u, '');
    return /^\/[\w:/.-]*$/u.test(path) ? path : undefined;
}
function codeOf(node: ts.Expression, env: Env): Value {
    return { kind: 'code', node, env };
}
interface Match {
    readonly method?: string;
    readonly path?: string;
}
interface Frame extends Match {
    readonly env: Env;
    // Checks that stand before and apply to everything after them.
    readonly before: readonly ts.Statement[];
}

/** Servers that compare method and address by hand. */
export class Dispatch {
    readonly #offers: Offer[] = [];
    constructor(
        private readonly resolver: Resolver,
        private readonly wordings: Wordings
    ) {}
    offers(files: readonly ts.SourceFile[]): readonly Offer[] {
        for (const file of files) if (/\bmethod\b/u.test(file.text)) this.#functions(file);
        return this.#offers;
    }
    #functions(node: ts.Node): void {
        ts.forEachChild(node, (child) => {
            if (isFunction(child) && child.body && ts.isBlock(child.body)) {
                const env = this.resolver.bind({ kind: 'function', node: child, env: nowhere }, []);
                this.#statements(child.body.statements, { env, before: [] });
            }
            this.#functions(child);
        });
    }
    #statements(statements: readonly ts.Statement[], frame: Frame): void {
        const before = [...frame.before];
        for (const statement of statements) {
            const inner = { ...frame, before };
            if (ts.isIfStatement(statement)) {
                if (!this.#branch(statement, inner)) before.push(statement);
            } else if (ts.isSwitchStatement(statement)) this.#switch(statement, inner);
            else if (ts.isTryStatement(statement))
                this.#statements(statement.tryBlock.statements, inner);
            else if (ts.isBlock(statement)) this.#statements(statement.statements, inner);
            else before.push(statement);
        }
    }
    /** True when the branch belongs to certain requests only. */
    #branch(node: ts.IfStatement, frame: Frame): boolean {
        const found = this.#match({ kind: 'code', node: node.expression, env: frame.env });
        const chosen = found.method !== undefined || found.path !== undefined;
        if (chosen) this.#choose(node, blockOf(node.thenStatement), { ...frame, ...found });
        if (node.elseStatement) this.#statements(blockOf(node.elseStatement), frame);
        return chosen;
    }
    #choose(node: ts.Node, statements: readonly ts.Statement[], frame: Frame): void {
        const { method, path, env, before } = frame;
        if (method === undefined || path === undefined) {
            this.#statements(statements, frame);
            return;
        }
        const parts: readonly Block[] = [
            { statements: [...before], env },
            { statements, env },
        ];
        this.#offers.push({ method, path, node, parts, needs: [] });
    }
    #switch(node: ts.SwitchStatement, frame: Frame): void {
        const { env } = frame;
        const value: Value = { kind: 'code', node: node.expression, env };
        for (const clause of node.caseBlock.clauses) {
            if (!ts.isCaseClause(clause)) continue;
            const found = this.#equal(value, { kind: 'code', node: clause.expression, env });
            const statements = clause.statements.flatMap((item) => blockOf(item));
            if (found) this.#choose(clause, statements, { ...frame, ...found });
        }
    }
    #match(value: Value): Match {
        let current = value;
        for (let step = 0; step < 8 && current.kind === 'code'; step++) {
            const { env } = current;
            const node = bare(current.node);
            if (ts.isBinaryExpression(node)) {
                const { left, right, operatorToken } = node;
                const { kind } = operatorToken;
                if (kind === ts.SyntaxKind.AmpersandAmpersandToken)
                    return {
                        ...this.#match(codeOf(left, env)),
                        ...this.#match(codeOf(right, env)),
                    };
                const same =
                    kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                    kind === ts.SyntaxKind.EqualsEqualsToken;
                return (
                    (same ? this.#equal(codeOf(left, env), codeOf(right, env)) : undefined) ?? {}
                );
            }
            const called = ts.isCallExpression(node) ? this.#called(node, env) : undefined;
            if (called) return called;
            const next = this.resolver.step(current);
            if (next === current) return {};
            current = next;
        }
        return {};
    }
    /** `method === 'GET'`, `pathname === '/api/plans'` and `key === 'GET /api/plans'` */
    #equal(one: Value, other: Value): Match | undefined {
        const [left, right] = [this.wordings.single(one), this.wordings.single(other)];
        const literal = [left, right].find((text) => text !== undefined && !text.includes('{}'));
        const value = literal === left ? other : one;
        if (literal === undefined) return undefined;
        const [, verb, address] = /^([A-Z]+) (\/\S*)$/u.exec(literal) ?? [];
        if (verb !== undefined && address !== undefined && isVerb(verb))
            return { method: verb, path: address };
        const names = [...namesOf(value), ...namesOf(this.resolver.resolve(value))];
        if (methods.has(literal) && names.some((name) => /method/iu.test(name)))
            return { method: literal };
        return literal.startsWith('/') && isPageName(names) ? { path: literal } : undefined;
    }
    /** `pattern.exec(pathname)`, `pathname.match(pattern)` and `is(request, 'GET', '/api/plans')` */
    #called(call: ts.CallExpression, env: Env): Match | undefined {
        const callee = bare(call.expression);
        const subject = ts.isPropertyAccessExpression(callee) ? [callee.expression] : [];
        const values = [...subject, ...call.arguments].map((node) => this.resolver.of(node, env));
        const patterns = values.flatMap((value) => {
            const regex = value.kind === 'code' && ts.isRegularExpressionLiteral(value.node);
            return regex ? (pathOfRegex(value.node.text) ?? []) : [];
        });
        const literals = values.flatMap((value) => literalOf(value) ?? []);
        const method = literals.find((text) => methods.has(text));
        const start = ts.isPropertyAccessExpression(callee) && callee.name.text === 'startsWith';
        const address = literals.find((text) => text.startsWith('/'));
        const path =
            patterns[0] ?? (start && address?.endsWith('/') === true ? address + ':id' : address);
        if (path === undefined && method === undefined) return undefined;
        const about =
            patterns.length > 0 ||
            method !== undefined ||
            values.some((v) => isPageName(namesOf(v)));
        if (!about) return undefined;
        return {
            ...(method === undefined ? {} : { method }),
            ...(path === undefined ? {} : { path }),
        };
    }
}
