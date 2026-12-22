import ts from 'typescript';
import type { FactOf } from '@ade/contracts';
import { blockOf } from './conditions.js';
import type { Resolver } from './resolver.js';
import { safeText } from './secrets.js';
import {
    bare,
    calleeName,
    keyOf,
    literalOf,
    namesIn,
    namesOf,
    returnsOf,
    type CodeValue,
    type Env,
    type Value,
} from './values.js';

export type Rule = FactOf<'endpoint'>['rules'][number];
const { SyntaxKind } = ts;

/** The limit that a comparison sets when it has to be true. */
const limits: ReadonlyMap<ts.SyntaxKind, { readonly side: string; readonly step: number }> =
    new Map([
        [SyntaxKind.GreaterThanToken, { side: 'min', step: 1 }],
        [SyntaxKind.GreaterThanEqualsToken, { side: 'min', step: 0 }],
        [SyntaxKind.LessThanToken, { side: 'max', step: -1 }],
        [SyntaxKind.LessThanEqualsToken, { side: 'max', step: 0 }],
    ]);
const opposite: ReadonlyMap<ts.SyntaxKind, ts.SyntaxKind> = new Map([
    [SyntaxKind.GreaterThanToken, SyntaxKind.LessThanEqualsToken],
    [SyntaxKind.LessThanEqualsToken, SyntaxKind.GreaterThanToken],
    [SyntaxKind.LessThanToken, SyntaxKind.GreaterThanEqualsToken],
    [SyntaxKind.GreaterThanEqualsToken, SyntaxKind.LessThanToken],
    [SyntaxKind.EqualsEqualsToken, SyntaxKind.ExclamationEqualsToken],
    [SyntaxKind.EqualsEqualsEqualsToken, SyntaxKind.ExclamationEqualsEqualsToken],
    [SyntaxKind.ExclamationEqualsToken, SyntaxKind.EqualsEqualsToken],
    [SyntaxKind.ExclamationEqualsEqualsToken, SyntaxKind.EqualsEqualsEqualsToken],
]);
const same = new Set([SyntaxKind.EqualsEqualsToken, SyntaxKind.EqualsEqualsEqualsToken]);
const different = new Set([
    SyntaxKind.ExclamationEqualsToken,
    SyntaxKind.ExclamationEqualsEqualsToken,
]);
/** Names under which a handler receives what was sent. */
const received =
    /^(?:req|request|c|ctx|context|event|body|json|query|params?|input|form|formdata|payload|fields|data|values|draft|search|searchparams|url)$/iu;
const readers = /^(?:get|getAll|param|query|header|field|formValue)$/u;
const neutral = /^(?:String|Number|Boolean|parseInt|parseFloat|BigInt)$/u;
const tidying = /^(?:trim|slice|toString|toLowerCase|toUpperCase|normalize|replace|replaceAll)$/u;

/** Texts of a list that is written in the code. */
export function choicesOf(
    resolver: Resolver,
    node: ts.Expression | undefined,
    env: Env
): readonly string[] {
    const items = node ? (resolver.items({ kind: 'code', node, env }) ?? []) : [];
    const names = items.flatMap((item) => literalOf(resolver.resolve(item)) ?? []);
    return names.length > 0 ? [enumOf(names)] : [];
}

/** Reads the checks that a server makes by hand before it accepts a request. */
export class CheckReader {
    constructor(private readonly resolver: Resolver) {}

    /** Checks by hand that lead to a refusal: `if (title.length > 40) return bad()` */
    refusal(node: ts.Expression, env: Env): readonly Rule[] {
        return this.#asked({ kind: 'code', node, env }, false, 0);
    }
    /** Checks by hand without which nothing is accepted: `if (fits(title)) return title; throw bad()` */
    demand(node: ts.Expression, env: Env): readonly Rule[] {
        return this.#asked({ kind: 'code', node, env }, true, 0);
    }
    /** What a condition asks for so that it is true, or false. */
    #asked(value: Value, wanted: boolean, depth: number): readonly Rule[] {
        if (value.kind !== 'code' || depth > 12) return [];
        const { env } = value;
        const node = bare(value.node);
        if (ts.isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken)
            return this.#asked({ kind: 'code', node: node.operand, env }, !wanted, depth + 1);
        if (ts.isBinaryExpression(node)) return this.#joined(node, env, wanted, depth);
        if (ts.isCallExpression(node)) return this.#called(node, env, wanted, depth);
        if (ts.isConditionalExpression(node)) return this.#either(node, env, wanted, depth);
        const next = this.resolver.step({ ...value, node });
        const checked = next.kind === 'code' && this.#checks(bare(next.node), next.env);
        const found = checked ? this.#asked(next, wanted, depth + 1) : [];
        return found.length === 0 && wanted ? this.#rule(value, 'required') : found;
    }
    #joined(
        { left, right, operatorToken: { kind } }: ts.BinaryExpression,
        env: Env,
        wanted: boolean,
        depth: number
    ): readonly Rule[] {
        const all = wanted ? SyntaxKind.AmpersandAmpersandToken : SyntaxKind.BarBarToken;
        if (kind === all)
            return [left, right].flatMap((node) =>
                this.#asked({ kind: 'code', node, env }, wanted, depth + 1)
            );
        if (kind === SyntaxKind.AmpersandAmpersandToken || kind === SyntaxKind.BarBarToken)
            return this.#optional(left, right, env, { wanted, depth });
        const subject: CodeValue = { kind: 'code', node: left, env };
        return this.#compared(subject, right, wanted ? kind : (opposite.get(kind) ?? null), depth);
    }
    /** A comparison that has to be true. Null for one that is only known to be refused. */
    #compared(
        subject: CodeValue,
        right: ts.Expression,
        kind: ts.SyntaxKind | null,
        depth: number
    ): readonly Rule[] {
        const other: Value = { ...subject, node: right };
        const limit = literalOf(this.resolver.resolve(other));
        if (kind === null) return [];
        if (kind === SyntaxKind.InKeyword)
            return this.#rule(subject, enumOf([...this.resolver.entries(other).keys()]));
        const typed = bare(subject.node);
        // Something that has to be a text or a number cannot be missing.
        if (ts.isTypeOfExpression(typed))
            return same.has(kind) && limit !== 'undefined'
                ? this.#rule({ ...subject, node: typed.expression }, 'required')
                : [];
        if (same.has(kind))
            return limit === undefined || limit === '' ? [] : this.#rule(subject, enumOf([limit]));
        if (!different.has(kind)) return this.#limited(subject, limit, kind);
        const missing =
            isNothing(this.resolver.resolve(other)) || (limit === '0' && this.#isSize(subject));
        if (!missing) return [];
        // `text(body.title) !== undefined` asks for all that the function asks for.
        const found = this.#asked(subject, true, depth + 1);
        return found.length > 0 ? found : this.#rule(subject, 'required');
    }
    /** `note !== undefined && note.length > 200` limits a field that may be missing. */
    #optional(
        left: ts.Expression,
        right: ts.Expression,
        env: Env,
        { wanted, depth }: { readonly wanted: boolean; readonly depth: number }
    ): readonly Rule[] {
        const of = (node: ts.Expression, holds: boolean) =>
            this.#asked({ kind: 'code', node, env }, holds, depth + 1);
        const inner = bare(left);
        const typed =
            ts.isBinaryExpression(inner) && ts.isTypeOfExpression(inner.left)
                ? this.#source({ kind: 'code', node: inner.left.expression, env })
                : undefined;
        const [one] = of(left, wanted);
        const [other] = of(right, wanted);
        // `kind !== 'a' && kind !== 'b'` leaves both.
        if (one?.field === other?.field && one?.rule.startsWith('enum=') === true)
            return [{ ...one, rule: one.rule + '|' + (other?.rule.slice(5) ?? '') }];
        const present = of(left, !wanted).filter(({ rule }) => rule === 'required');
        const fields = new Set([typed, ...present.map(({ field }) => field)]);
        return of(right, wanted).filter(
            ({ field, rule }) => fields.has(field) && rule !== 'required'
        );
    }
    /** Functions of the project are read, common checks are known by their names. */
    #called(node: ts.CallExpression, env: Env, wanted: boolean, depth: number): readonly Rule[] {
        const run = this.resolver.function(node, env);
        const body = run?.called.node.body;
        if (!run || !body) return wanted ? this.#known(node, env) : [];
        const inner = this.resolver.bind(run.called, run.values);
        return ts.isBlock(body)
            ? this.#ends(body.statements, inner, wanted, depth)
            : this.#asked({ kind: 'code', node: body, env: inner }, wanted, depth + 1);
    }
    /** `kinds.includes(kind)` and `Number.isInteger(seats)` */
    #known(node: ts.CallExpression, env: Env): readonly Rule[] {
        const [first] = this.resolver.arguments(node, env);
        const callee = bare(node.expression);
        if (!first) return [];
        const name = calleeName(node);
        if (name === 'isInteger' || name === 'isSafeInteger') return this.#rule(first, 'int');
        if (name === 'test') return this.#rule(first, 'regex');
        if (name === 'some' || name === 'find') return this.#listed(first);
        if (name !== 'includes' && name !== 'has') return [];
        const [list] = ts.isPropertyAccessExpression(callee)
            ? choicesOf(this.resolver, callee.expression, env)
            : [];
        return this.#rule(first, list ?? 'enum');
    }
    /** `kinds.some((kind) => kind.id === body.kind)` */
    #listed(test: Value): readonly Rule[] {
        const check = this.resolver.resolve(test);
        if (check.kind !== 'function') return [];
        const result = this.resolver.result(check, []);
        const node = result?.kind === 'code' ? bare(result.node) : undefined;
        if (result?.kind !== 'code' || !node || !ts.isBinaryExpression(node)) return [];
        if (!same.has(node.operatorToken.kind)) return [];
        const own = new Set(check.node.parameters.flatMap(({ name }) => namesIn(name)));
        return [node.left, node.right].flatMap((side) =>
            own.has(namesIn(side)[0] ?? '') ? [] : this.#rule({ ...result, node: side }, 'enum')
        );
    }
    /** `fits ? value : null` is only a value when it fits. */
    #either(
        { condition, whenTrue, whenFalse }: ts.ConditionalExpression,
        env: Env,
        wanted: boolean,
        depth: number
    ): readonly Rule[] {
        const [first, second] = [whenTrue, whenFalse].map((node) =>
            isNothing(this.resolver.of(node, env))
        );
        if (!wanted || first === second) return [];
        const kept = first === true ? whenFalse : whenTrue;
        return [
            { node: condition, holds: first !== true },
            { node: kept, holds: true },
        ].flatMap(({ node, holds }) => this.#asked({ kind: 'code', node, env }, holds, depth + 1));
    }
    /** What a function asks for before it answers with something. */
    #ends(
        statements: readonly ts.Statement[],
        env: Env,
        wanted: boolean,
        depth: number
    ): readonly Rule[] {
        const rules: Rule[] = [];
        for (const statement of statements) {
            if (ts.isReturnStatement(statement)) {
                const { expression: node } = statement;
                const own = node ? this.#asked({ kind: 'code', node, env }, wanted, depth + 1) : [];
                return [...rules, ...own];
            }
            if (!ts.isIfStatement(statement)) continue;
            const { expression: node, thenStatement } = statement;
            const [last] = blockOf(thenStatement).slice(-1);
            if (!last || !ts.isReturnStatement(last)) continue;
            const refused = !last.expression || isNothing(this.resolver.of(last.expression, env));
            if (refused === wanted)
                rules.push(...this.#asked({ kind: 'code', node, env }, false, depth + 1));
        }
        return rules;
    }
    #checks(node: ts.Expression, env: Env): boolean {
        if (ts.isConditionalExpression(node) || isCheck(node)) return true;
        if (!ts.isCallExpression(node)) return false;
        const known = /^(?:includes|has|test|some|find|isInteger|isSafeInteger)$/u;
        return known.test(calleeName(node)) || this.resolver.function(node, env) !== undefined;
    }
    #limited(subject: CodeValue, limit: string | undefined, kind: ts.SyntaxKind): readonly Rule[] {
        const asked = limits.get(kind);
        if (!asked || limit === undefined) return [];
        const amount = String(Number(limit) + asked.step);
        const rule = asked.side + (this.#isSize(subject) ? 'length' : '') + '=' + amount;
        // Every text has at least no letters, and one that needs a letter cannot be missing.
        if (rule === 'minlength=0') return [];
        const needed = rule === 'minlength=1' ? this.#rule(subject, 'required') : [];
        return [...needed, ...this.#rule(subject, rule)];
    }
    /** `const { length } = title` and `title.trim().length` */
    #isSize(value: Value): boolean {
        let current = value;
        for (let step = 0; step < 6 && current.kind === 'code'; step++) {
            const node = bare(current.node);
            if (ts.isPropertyAccessExpression(node)) return node.name.text === 'length';
            const next = this.resolver.step(current);
            if (next === current) return false;
            current = next;
        }
        return current.kind === 'open' && current.names.at(-1) === 'length';
    }
    #rule(value: Value, rule: string): readonly Rule[] {
        const field = this.#source(value);
        return field === undefined ? [] : [{ field: safeText(field), rule }];
    }
    /** The field of the request that a value comes from. Undefined for everything else. */
    #source(value: Value): string | undefined {
        const names: string[] = [];
        let current = value;
        for (let step = 0; step < 30; step++) {
            const own = this.#sent(current);
            if (own !== undefined) return own;
            const inner = inside(current);
            if (!inner && this.#stored(current)) return undefined;
            names.push(...namesOf(current));
            const next =
                inner ??
                this.#measured(current) ??
                this.#kept(current) ??
                this.resolver.step(current);
            if (next === current) break;
            current = next;
        }
        const last = namesOf(current);
        // What a lookup returns was not sent by anybody.
        if (current.kind === 'code' && !ts.isPropertyAccessExpression(current.node))
            return undefined;
        const sent = last.length === 1 || names.some((name) => received.test(name));
        return sent ? last.findLast((name) => !received.test(name)) : undefined;
    }
    /** `store.find(body.id).title` belongs to a record although a request names the record. */
    #stored(value: Value): boolean {
        const node = value.kind === 'code' ? bare(value.node) : undefined;
        if (value.kind !== 'code' || !node || !ts.isPropertyAccessExpression(node)) return false;
        const owner = this.resolver.of(node.expression, value.env);
        const called = owner.kind === 'code' && ts.isCallExpression(bare(owner.node));
        return called && !this.#arrived(owner);
    }
    /** `request.json()`, `read(request)` and `JSON.parse(await request.text())` */
    #arrived(value: Value, depth = 0): boolean {
        const node = value.kind === 'code' ? bare(value.node) : undefined;
        if (value.kind !== 'code' || !node || depth > 4)
            return received.test(namesOf(value).at(-1) ?? '');
        if (!ts.isCallExpression(node)) {
            const next = this.resolver.step(value);
            const named = isPlain(node) && received.test(namesIn(node).at(-1) ?? '');
            return named || (next !== value && this.#arrived(next, depth + 1));
        }
        const callee = bare(node.expression);
        const parts = ts.isPropertyAccessExpression(callee)
            ? [callee.expression, ...node.arguments]
            : node.arguments;
        return parts.some((part) => this.#arrived({ ...value, node: part }, depth + 1));
    }
    /** `const { length } = title.trim()` */
    #measured(value: Value): Value | undefined {
        const node = value.kind === 'code' ? bare(value.node) : undefined;
        const symbol =
            node && ts.isIdentifier(node) ? this.resolver.code.symbolOf(node) : undefined;
        const [item] = symbol?.declarations ?? [];
        if (value.kind !== 'code' || !item || !ts.isBindingElement(item)) return undefined;
        const { parent } = item.parent;
        const sized = keyOf(item.propertyName ?? item.name) === 'length';
        return sized && ts.isVariableDeclaration(parent) && parent.initializer
            ? { ...value, node: parent.initializer }
            : undefined;
    }
    /** The value that is left when a check passes: `fits ? title : null` */
    #kept(value: Value): Value | undefined {
        if (value.kind !== 'code') return undefined;
        const { env } = value;
        const node = bare(value.node);
        const something = (nodes: readonly ts.Expression[], inner: Env) =>
            nodes
                .map((item): Value => ({ kind: 'code', node: item, env: inner }))
                .findLast((item) => !isNothing(this.resolver.resolve(item)));
        if (ts.isConditionalExpression(node))
            return something([node.whenFalse, node.whenTrue], env);
        const run = ts.isCallExpression(node) ? this.resolver.function(node, env) : undefined;
        const body = run?.called.node.body;
        if (!run || !body || !ts.isBlock(body)) return undefined;
        const returned = returnsOf(body).flatMap(({ expression }) => expression ?? []);
        return something(returned, this.resolver.bind(run.called, run.values));
    }
    /** `query.get('wood')` */
    #sent(value: Value): string | undefined {
        const node = value.kind === 'code' ? bare(value.node) : undefined;
        if (value.kind !== 'code' || !node || !ts.isCallExpression(node)) return undefined;
        const [first, second] = node.arguments;
        const callee = bare(node.expression);
        // `Reflect.get(body, 'title')`
        if (second && callee.getText() === 'Reflect.get')
            return literalOf(this.resolver.of(second, value.env));
        if (!first || !readers.test(calleeName(node)) || !ts.isPropertyAccessExpression(callee))
            return undefined;
        const subject = [
            ...namesIn(callee.expression),
            ...namesOf(this.resolver.of(callee.expression, value.env)),
        ];
        const asked = subject.some((name) => received.test(name));
        return asked ? literalOf(this.resolver.of(first, value.env)) : undefined;
    }
}
function enumOf(values: readonly string[]): string {
    return 'enum=' + safeText(values.join('|'));
}
/** `null`, `undefined`, `false` and an empty text. */
function isNothing(value: Value): boolean {
    if (value.kind === 'absent') return true;
    if (value.kind !== 'code') return false;
    const { kind } = value.node;
    const word = kind === SyntaxKind.NullKeyword || kind === SyntaxKind.FalseKeyword;
    return word || literalOf(value) === '';
}
function isCheck(node: ts.Expression): boolean {
    const negated =
        ts.isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken;
    const { kind } = ts.isBinaryExpression(node) ? node.operatorToken : node;
    return (
        negated ||
        limits.has(kind) ||
        same.has(kind) ||
        different.has(kind) ||
        kind === SyntaxKind.AmpersandAmpersandToken
    );
}
/** `String(body.title ?? '').trim()` is about the title. */
function inside(value: Value): Value | undefined {
    if (value.kind !== 'code') return undefined;
    const node = bare(value.node);
    const inner = ts.isCallExpression(node) ? argumentOf(node) : partOf(node);
    return inner && { ...value, node: inner };
}
function partOf(node: ts.Expression): ts.Expression | undefined {
    if (ts.isBinaryExpression(node)) {
        const { kind } = node.operatorToken;
        const other = kind === SyntaxKind.QuestionQuestionToken || kind === SyntaxKind.BarBarToken;
        return other ? node.left : undefined;
    }
    if (ts.isPropertyAccessExpression(node))
        return node.name.text === 'length' ? node.expression : undefined;
    // `[...title].length` counts letters.
    const [only] = ts.isArrayLiteralExpression(node) ? node.elements : [];
    return only && ts.isSpreadElement(only) ? only.expression : undefined;
}
function argumentOf(node: ts.CallExpression): ts.Expression | undefined {
    const callee = bare(node.expression);
    const [first] = node.arguments;
    if (callee.getText() === 'Array.from') return first;
    if (ts.isIdentifier(callee)) return neutral.test(callee.text) ? first : undefined;
    const tidies = ts.isPropertyAccessExpression(callee) && tidying.test(callee.name.text);
    return tidies ? callee.expression : undefined;
}
/** `request` and `context.request`, but no longer expression. */
function isPlain(node: ts.Node): boolean {
    return (
        ts.isIdentifier(node) || (ts.isPropertyAccessExpression(node) && isPlain(node.expression))
    );
}
