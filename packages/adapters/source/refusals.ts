import ts from 'typescript';
import type { Resolver } from './resolver.js';
import {
    bare,
    calleeName,
    isFunction,
    keyOf,
    literalOf,
    namesIn,
    nowhere,
    type Env,
} from './values.js';

const denied = /unauthori[sz]ed|unauthenticated|forbidden|denied/iu;
const invalid = /badrequest|unprocessable|invalid|validation|(?:input|request)error/iu;
/** Answers that refuse a request, by their status or their name. */
export type Refusal = 'access' | 'login' | 'input' | 'hidden';

const statuses: Readonly<Record<string, Refusal>> = {
    '400': 'input',
    '401': 'login',
    '403': 'access',
    '404': 'hidden',
    '422': 'input',
};
const status = /^(?:status|statusCode|code)$/u;
const faults = /^(?:errors?|problems?|issues?)$/u;
function refusalOf(node: ts.Node): Refusal | undefined {
    if (ts.isNumericLiteral(node)) return isStatus(node) ? statuses[node.text] : undefined;
    if (ts.isReturnStatement(node) && isFault(node.expression)) return 'input';
    if (isNoted(node)) return 'input';
    if (!ts.isIdentifier(node)) return undefined;
    if (denied.test(node.text)) return /auth/iu.test(node.text) ? 'login' : 'access';
    if (/^(?:send)?notfound$/iu.test(node.text)) return 'hidden';
    return invalid.test(node.text) ? 'input' : undefined;
}
const waiting = /^(?:setTimeout|setInterval|sleep|delay|wait\w*|slice|min|max|resize)$/u;
/** Whether a number stands where a status belongs. In `sleep(400)` and `limit || 400` it does not. */
function isStatus(node: ts.Node): boolean {
    const { parent } = node;
    if (ts.isParenthesizedExpression(parent) || ts.isConditionalExpression(parent))
        return isStatus(parent);
    if (ts.isCallExpression(parent)) return !waiting.test(calleeName(parent));
    if (ts.isPropertyAssignment(parent)) return status.test(keyOf(parent.name) ?? '');
    const sets =
        ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
    if (sets) return status.test(namesIn(parent.left).at(-1) ?? '');
    return [ts.isNewExpression, ts.isReturnStatement, ts.isArrayLiteralExpression].some((is) =>
        is(parent)
    );
}
/** `errors.push('title')` and `errors.title = 'missing'` */
function isNoted(node: ts.Node): boolean {
    const target = ts.isCallExpression(node)
        ? node.expression
        : ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
          ? node.left
          : undefined;
    const member = target && !ts.isIdentifier(target) ? namesIn(target) : [];
    return member.length > 1 && faults.test(member[0] ?? '');
}
/** `return { error: 'title' }` and `return { ok: false }` */
function isFault(node: ts.Expression | undefined): boolean {
    const inner = node && bare(node);
    if (!inner || !ts.isObjectLiteralExpression(inner)) return false;
    return inner.properties.some((item) => {
        const key = keyOf(item.name) ?? '';
        if (faults.test(key)) return true;
        const { initializer } = ts.isPropertyAssignment(item) ? item : {};
        return (
            /^(?:ok|success|valid)$/u.test(key) && initializer?.kind === ts.SyntaxKind.FalseKeyword
        );
    });
}

/** `status = 400`, `super(400, message)` and `constructor(message, status = 400)` in a class. */
function statusIn(node: ts.Node): Refusal | undefined {
    const named =
        (ts.isPropertyDeclaration(node) || ts.isParameter(node)) &&
        status.test(keyOf(node.name) ?? '');
    if (named && node.initializer && ts.isNumericLiteral(node.initializer))
        return statuses[node.initializer.text];
    const passes = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.SuperKeyword;
    if (passes)
        for (const argument of node.arguments)
            if (ts.isNumericLiteral(argument)) return statuses[argument.text];
    return ts.forEachChild(node, statusIn);
}

/** Finds out whether a part of a server turns a request away. */
export class Refusals {
    readonly #classes = new Map<ts.Node, Refusal | undefined>();
    #handled: ReadonlyMap<ts.Node, Refusal> | undefined;
    constructor(private readonly resolver: Resolver) {}
    of(node: ts.Node, env: Env, depth = 0): Refusal | undefined {
        if (ts.isIfStatement(node) || isFunction(node)) return undefined;
        const own = refusalOf(node) ?? this.#status(node, env) ?? this.#made(node);
        if (own) return own;
        const inner = ts.forEachChild(node, (child) => this.of(child, env, depth));
        if (inner || depth > 2 || !ts.isCallExpression(node)) return inner;
        const run = this.resolver.function(node, env);
        const body = run?.called.node.body;
        return run && body && this.of(body, this.resolver.bind(run.called, run.values), depth + 1);
    }
    /** A status that is written somewhere else: `reply(Status.badInput)` */
    #status(node: ts.Node, env: Env): Refusal | undefined {
        const { parent } = node;
        const given =
            (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
            (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) &&
            parent.arguments?.includes(node) === true;
        if (!given) return undefined;
        return statuses[literalOf(this.resolver.of(node, env)) ?? ''];
    }
    /** `new Refused(message)`, whose class or whose handler knows the status. */
    #made(node: ts.Node): Refusal | undefined {
        return ts.isNewExpression(node) ? this.#class(this.#declared(node.expression)) : undefined;
    }
    #declared(node: ts.Expression): ts.ClassLikeDeclaration | undefined {
        return this.resolver.code
            .symbolOf(node)
            ?.declarations?.find((item) => ts.isClassLike(item));
    }
    #class(node: ts.ClassLikeDeclaration | undefined): Refusal | undefined {
        if (!node) return undefined;
        if (this.#classes.has(node)) return this.#classes.get(node);
        this.#classes.set(node, undefined);
        const [base] = node.heritageClauses?.flatMap(({ types }) => types) ?? [];
        const found =
            this.#answers().get(node) ??
            statusIn(node) ??
            (base && this.#class(this.#declared(base.expression)));
        this.#classes.set(node, found);
        return found;
    }
    /** `if (error instanceof Refused) return reply(400)` */
    #answers(): ReadonlyMap<ts.Node, Refusal> {
        if (this.#handled) return this.#handled;
        const handled = new Map<ts.Node, Refusal>();
        // Classes that are asked for in the meantime are known by what they say themselves.
        this.#handled = handled;
        const { code } = this.resolver;
        const tests = code.all(code.files, (node) => ts.isBinaryExpression(node));
        for (const { left, right, operatorToken, parent } of tests) {
            if (operatorToken.kind !== ts.SyntaxKind.InstanceOfKeyword) continue;
            const answer = ts.isIfStatement(parent)
                ? parent.thenStatement
                : ts.isConditionalExpression(parent)
                  ? parent.whenTrue
                  : undefined;
            const declared = this.#declared(right);
            const found = answer && left !== answer ? this.of(answer, nowhere) : undefined;
            if (declared && found) handled.set(declared, found);
        }
        return handled;
    }
}
