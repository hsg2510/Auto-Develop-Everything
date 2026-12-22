import ts from 'typescript';
import type { Need } from '@ade/contracts';
import type { Resolver } from './resolver.js';
import {
    accessOf,
    asked,
    dataNeed,
    isAddress,
    isBusy,
    isBusyWord,
    isPageName,
    unknownNeed,
} from './vocabulary.js';
import {
    bare,
    calleeName,
    isFunction,
    literalOf,
    namesIn,
    namesOf,
    open,
    type CodeValue,
    type Env,
    type FunctionValue,
    type StateValue,
    type Value,
} from './values.js';

/** One thing that has to be so. States become settings once all controls of the page are known. */
export type Term =
    | { readonly kind: 'need'; readonly need: Need }
    | {
          readonly kind: 'state';
          readonly state: StateValue;
          // Null when any value will do.
          readonly value: string | null;
          readonly negated: boolean;
          // What the names say in case that no control of the page changes it.
          readonly otherwise: Need;
      }
    | { readonly kind: 'page'; readonly path: string }
    | { readonly kind: 'any'; readonly options: readonly Terms[] };
export type Terms = readonly Term[];
/** Null when it can never be so. */
export type Outcome = Terms | null;

export function both(one: Outcome, other: Outcome): Outcome {
    return one && other && [...one, ...other];
}
export function either(one: Outcome, other: Outcome): Outcome {
    if (one === null) return other;
    if (other === null) return one;
    return one.length === 0 || other.length === 0 ? [] : [{ kind: 'any', options: [one, other] }];
}
function fixed(holds: boolean): Outcome {
    return holds ? [] : null;
}

const kept = new Set([
    'trim',
    'toString',
    'toLowerCase',
    'toUpperCase',
    'normalize',
    'valueOf',
    'replace',
    'replaceAll',
    'filter',
    'keys',
    'values',
]);
const converted = new Set(['Boolean', 'String', 'Number', 'parseInt', 'parseFloat']);
const { SyntaxKind } = ts;
const equal = new Set([SyntaxKind.EqualsEqualsToken, SyntaxKind.EqualsEqualsEqualsToken]);
const unequal = new Set([
    SyntaxKind.ExclamationEqualsToken,
    SyntaxKind.ExclamationEqualsEqualsToken,
]);
const order: ReadonlyMap<ts.SyntaxKind, (a: number, b: number) => boolean> = new Map([
    [SyntaxKind.LessThanToken, (a: number, b: number) => a < b],
    [SyntaxKind.LessThanEqualsToken, (a: number, b: number) => a <= b],
    [SyntaxKind.GreaterThanToken, (a: number, b: number) => a > b],
    [SyntaxKind.GreaterThanEqualsToken, (a: number, b: number) => a >= b],
]);
const mirrored: ReadonlyMap<ts.SyntaxKind, ts.SyntaxKind> = new Map([
    [SyntaxKind.LessThanToken, SyntaxKind.GreaterThanToken],
    [SyntaxKind.LessThanEqualsToken, SyntaxKind.GreaterThanEqualsToken],
    [SyntaxKind.GreaterThanToken, SyntaxKind.LessThanToken],
    [SyntaxKind.GreaterThanEqualsToken, SyntaxKind.LessThanEqualsToken],
]);
const words: ReadonlyMap<ts.SyntaxKind, boolean> = new Map([
    [SyntaxKind.TrueKeyword, true],
    [SyntaxKind.FalseKeyword, false],
    [SyntaxKind.NullKeyword, false],
    [SyntaxKind.ObjectLiteralExpression, true],
    [SyntaxKind.ArrayLiteralExpression, true],
    [SyntaxKind.NewExpression, true],
    [SyntaxKind.RegularExpressionLiteral, true],
    [SyntaxKind.TemplateExpression, true],
    [SyntaxKind.JsxElement, true],
    [SyntaxKind.JsxFragment, true],
    [SyntaxKind.JsxSelfClosingElement, true],
]);
/** Truth of something that is written in the code. Undefined when it is only known later. */
function truthOf(value: Value): boolean | undefined {
    if (value.kind === 'absent') return false;
    if (value.kind === 'state' || value.kind === 'open') return undefined;
    if (value.kind !== 'code') return true;
    const literal = literalOf(value);
    if (literal === undefined) return words.get(value.node.kind);
    return ts.isNumericLiteral(value.node) ? Number(literal) !== 0 : literal !== '';
}

function isHook(value: Value): boolean {
    if (value.kind !== 'code' || !ts.isCallExpression(value.node)) return false;
    return /^use[A-Z]/u.test(calleeName(value.node));
}

/** Turns expressions into what they ask for. */
export class Conditions {
    #depth = 0;
    constructor(private readonly resolver: Resolver) {}

    /** What is needed for a value to be true, or to be false. */
    of(value: Value, wanted: boolean): Outcome {
        if (this.#depth > 40) return [];
        this.#depth++;
        try {
            return this.#judge(value, wanted);
        } finally {
            this.#depth--;
        }
    }
    #judge(value: Value, wanted: boolean): Outcome {
        const trail = this.#trail(value);
        const found = trail.at(-1) ?? value;
        const names = trail.map((step) => namesOf(step));
        if (names.some((list) => isBusy(list))) return fixed(!wanted);
        if (found.kind === 'state') return [this.#state(found, null, !wanted, names)];
        const truth = truthOf(found);
        const special = asked(trail, null, !wanted, this.#text);
        // A flag stays one although the code has a value for it.
        if (special && (truth === undefined || special.kind === 'flag'))
            return [{ kind: 'need', need: special }];
        if (truth !== undefined) return fixed(truth === wanted);
        // Hooks answer with records. The name that the component gives them says more.
        if (isHook(found)) return [{ kind: 'need', need: dataNeed(names[0] ?? [], !wanted) }];
        if (found.kind === 'code') return this.#expression(found, wanted);
        return [{ kind: 'need', need: dataNeed(namesOf(found), !wanted) }];
    }
    readonly #text = (value: Value): string | undefined => {
        const found = this.resolver.resolve(value);
        const node = found.kind === 'code' ? bare(found.node) : undefined;
        return node && ts.isStringLiteralLike(node) ? node.text : undefined;
    };
    /** Every step to where a value comes from, because names along the way tell what it means. */
    #trail(value: Value): readonly Value[] {
        const trail = [value];
        for (let current = value; trail.length < 60; ) {
            const next = this.resolver.step(current);
            if (next === current) break;
            trail.push(next);
            current = next;
        }
        return trail;
    }
    #state(
        state: StateValue,
        value: string | null,
        negated: boolean,
        names: readonly (readonly string[])[]
    ): Term {
        const access = names.map((list) => accessOf(list, value, negated)).find(Boolean);
        const otherwise = access ?? dataNeed(namesOf(state), negated);
        return { kind: 'state', state, value, negated, otherwise };
    }

    #expression({ node, env }: CodeValue, wanted: boolean): Outcome {
        const code = (inner: ts.Expression): CodeValue => ({ kind: 'code', node: inner, env });
        if (ts.isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken)
            return this.of(code(node.operand), !wanted);
        if (ts.isConditionalExpression(node)) {
            const { condition, whenTrue, whenFalse } = node;
            return either(
                both(this.of(code(condition), true), this.of(code(whenTrue), wanted)),
                both(this.of(code(condition), false), this.of(code(whenFalse), wanted))
            );
        }
        if (ts.isBinaryExpression(node)) return this.#binary(node, env, wanted);
        if (ts.isCallExpression(node)) return this.#call(node, env, wanted);
        return [{ kind: 'need', need: unknownNeed(namesIn(node), !wanted) }];
    }
    #binary(node: ts.BinaryExpression, env: Env, wanted: boolean): Outcome {
        const left: Value = { kind: 'code', node: node.left, env };
        const right: Value = { kind: 'code', node: node.right, env };
        const { kind } = node.operatorToken;
        if (kind === SyntaxKind.AmpersandAmpersandToken)
            return (wanted ? both : either)(this.of(left, wanted), this.of(right, wanted));
        if (kind === SyntaxKind.BarBarToken || kind === SyntaxKind.QuestionQuestionToken)
            return (wanted ? either : both)(this.of(left, wanted), this.of(right, wanted));
        if (equal.has(kind)) return this.#same(left, right, wanted);
        if (unequal.has(kind)) return this.#same(left, right, !wanted);
        const compare = order.has(kind) ? this.#order(left, right, kind, wanted) : undefined;
        return compare ?? [{ kind: 'need', need: unknownNeed(namesIn(node), !wanted) }];
    }

    #same(left: Value, right: Value, wanted: boolean): Outcome {
        const [one, other] = [this.resolver.resolve(left), this.resolver.resolve(right)];
        const [written, value] = truthOf(other) === undefined ? [one, right] : [other, left];
        const truth = truthOf(written);
        if (truth === undefined) return this.#related(one, other, !wanted);
        const literal = literalOf(written);
        const empty = literal === undefined || literal === '' || literal === '0';
        if (empty) return this.of(this.#size(value) ?? value, truth === wanted);
        return this.equals(value, literal, wanted);
    }
    /** Two values that are both only known at run time, such as the owner of a record. */
    #related(one: Value, other: Value, negated: boolean): Outcome {
        const names = [...namesOf(one), ...namesOf(other)];
        return [{ kind: 'need', need: dataNeed(names, negated) }];
    }
    equals(value: Value, literal: string, wanted: boolean): Outcome {
        const trail = this.#trail(value);
        const found = trail.at(-1) ?? value;
        const names = trail.map((step) => namesOf(step));
        const written = literalOf(found);
        if (names.some((list) => isPageName(list)) && isAddress(literal))
            return wanted ? [{ kind: 'page', path: literal }] : [];
        if (isBusyWord(literal)) return fixed(!wanted);
        if (found.kind === 'state') return [this.#state(found, literal, !wanted, names)];
        const special = asked(trail, literal, !wanted, this.#text);
        if (special && (written === undefined || special.kind === 'flag'))
            return [{ kind: 'need', need: special }];
        if (written !== undefined) return fixed((written === literal) === wanted);
        const inner = this.#inside(found);
        if (inner) return this.equals(inner, literal, wanted);
        if (found.kind === 'code' && ts.isConditionalExpression(found.node)) {
            const { condition, whenTrue, whenFalse } = found.node;
            const { env } = found;
            const branch = (node: ts.Expression, holds: boolean) =>
                both(
                    this.of({ kind: 'code', node: condition, env }, holds),
                    this.equals({ kind: 'code', node, env }, literal, wanted)
                );
            return either(branch(whenTrue, true), branch(whenFalse, false));
        }
        return [{ kind: 'need', need: dataNeed(namesOf(found), !wanted) }];
    }
    /** `value.trim()` and `Number(value)` ask for the same as the value. */
    #inside(value: Value): Value | undefined {
        if (value.kind !== 'code' || !ts.isCallExpression(value.node)) return undefined;
        const { node, env } = value;
        const callee = bare(node.expression);
        const [first] = node.arguments;
        const name = calleeName(node);
        if (ts.isPropertyAccessExpression(callee)) {
            const list = ts.isIdentifier(callee.expression) && callee.expression.text === 'Object';
            const from = list ? first : callee.expression;
            return kept.has(name) && from ? { kind: 'code', node: from, env } : undefined;
        }
        return converted.has(name) && first ? { kind: 'code', node: first, env } : undefined;
    }
    /** `value.length` */
    #size(value: Value): Value | undefined {
        for (const step of this.#trail(value)) {
            const node = step.kind === 'code' ? bare(step.node) : undefined;
            if (step.kind !== 'code' || !node || !ts.isPropertyAccessExpression(node)) continue;
            if (['length', 'size'].includes(node.name.text))
                return { kind: 'code', node: node.expression, env: step.env };
        }
        return undefined;
    }
    /** A lower limit asks for a value. An upper limit is met by an empty field. */
    #order(left: Value, right: Value, kind: ts.SyntaxKind, wanted: boolean): Outcome | undefined {
        const number = literalOf(this.resolver.resolve(right));
        if (number === undefined) {
            const turned = mirrored.get(kind);
            const written = literalOf(this.resolver.resolve(left)) !== undefined;
            return written && turned !== undefined
                ? this.#order(right, left, turned, wanted)
                : this.#related(this.resolver.resolve(left), this.resolver.resolve(right), !wanted);
        }
        const holds = order.get(kind);
        if (!holds || number === '') return undefined;
        const met = (amount: number) => holds(amount, Number(number)) === wanted;
        const amount = this.#size(left) ?? left;
        if (met(0)) return met(1) || met(Number(number) + 1) ? [] : this.of(amount, false);
        return this.of(amount, true);
    }

    #call(call: ts.CallExpression, env: Env, wanted: boolean): Outcome {
        const inner = this.#inside({ kind: 'code', node: call, env });
        if (inner) return this.of(inner, wanted);
        const run = this.resolver.function(call, env);
        if (run) return this.#body(run.called, run.values, wanted);
        const callee = bare(call.expression);
        const [first] = call.arguments;
        if (ts.isPropertyAccessExpression(callee) && first) {
            const list: Value = { kind: 'code', node: callee.expression, env };
            const member: Value = { kind: 'code', node: first, env };
            const found = this.#member(callee.name.text, list, member, wanted);
            if (found !== undefined) return found;
        }
        const page = this.#page(call, env);
        if (page !== undefined) return wanted ? [{ kind: 'page', path: page }] : [];
        return [{ kind: 'need', need: unknownNeed(namesIn(call), !wanted) }];
    }
    /** `matchPath('/plans/:id', location.pathname)` */
    #page(call: ts.CallExpression, env: Env): string | undefined {
        const values = [...call.arguments].map((node) => this.resolver.of(node, env));
        const pattern = values.map((value) => literalOf(value)).find((item) => isAddress(item));
        const about = namesIn(call).some((name) => isPageName([name]));
        return about ? pattern : undefined;
    }
    #member(name: string, list: Value, member: Value, wanted: boolean): Outcome | undefined {
        if (['includes', 'has', 'contains'].includes(name))
            return this.#within(list, member, wanted);
        if (name === 'startsWith') {
            const start = literalOf(this.resolver.resolve(member));
            const page = namesOf(this.resolver.resolve(list)).some((item) => isPageName([item]));
            if (page && start !== undefined && isAddress(start))
                return wanted ? [{ kind: 'page', path: start.replace(/\/$/u, '') + '/*' }] : [];
            return undefined;
        }
        // `/^\S+@\S+$/.test(email)`
        if (name === 'test') return wanted ? this.of(member, true) : [];
        if (['some', 'every', 'find', 'findIndex'].includes(name))
            return this.#some(list, member, wanted);
        return undefined;
    }
    #within(list: Value, member: Value, wanted: boolean): Outcome | undefined {
        const items = this.resolver.items(list);
        if (items) {
            const parts = items.map((item) => {
                const literal = literalOf(this.resolver.resolve(item));
                return literal === undefined ? [] : this.equals(member, literal, wanted);
            });
            return combine(parts, wanted ? either : both, wanted ? null : []);
        }
        const literal = literalOf(this.resolver.resolve(member));
        if (literal !== undefined) return this.equals(list, literal, wanted);
        const names = [
            ...namesOf(this.resolver.resolve(list)),
            ...namesOf(this.resolver.resolve(member)),
        ];
        const access = accessOf(names, null, !wanted);
        return [{ kind: 'need', need: access ?? dataNeed(names, !wanted) }];
    }
    #some(list: Value, test: Value, wanted: boolean): Outcome | undefined {
        const check = this.resolver.resolve(test);
        const items = this.resolver.items(list);
        if (check.kind !== 'function') return this.of(list, wanted);
        if (items && items.length <= 20) {
            const parts = items.map((item) => this.#body(check, [item], wanted));
            return combine(parts, wanted ? either : both, wanted ? null : []);
        }
        const names = namesOf(this.resolver.resolve(list));
        if (accessOf(names, null, false)) return this.#body(check, [open(...names)], wanted);
        return this.of(list, wanted);
    }

    /** What a filter asks for before it keeps an entry. */
    test(filter: Value, item: Value): Outcome {
        const check = this.resolver.resolve(filter);
        return check.kind === 'function' ? this.#body(check, [item], true) : [];
    }
    /** What it takes for a value to be one of several. */
    among(value: Value, others: readonly Value[]): Outcome {
        const parts = others.map((other) => this.#same(value, other, true));
        return combine(parts, either, null);
    }
    /** What a function asks for before it answers with true, or with false. */
    #body(called: FunctionValue, values: readonly Value[], wanted: boolean): Outcome {
        const { body } = called.node;
        const env = this.resolver.bind(called, values);
        if (!body) return [];
        if (!ts.isBlock(body)) return this.of({ kind: 'code', node: body, env }, wanted);
        return this.#ends(body.statements, env, wanted);
    }
    #ends(statements: readonly ts.Statement[], env: Env, wanted: boolean): Outcome {
        const [first, ...rest] = statements;
        if (!first) return fixed(!wanted);
        if (ts.isReturnStatement(first))
            return first.expression
                ? this.of({ kind: 'code', node: first.expression, env }, wanted)
                : fixed(!wanted);
        if (ts.isThrowStatement(first)) return null;
        if (!ts.isIfStatement(first)) return this.#ends(rest, env, wanted);
        const condition: Value = { kind: 'code', node: first.expression, env };
        const then = [...blockOf(first.thenStatement), ...rest];
        const otherwise = [...(first.elseStatement ? blockOf(first.elseStatement) : []), ...rest];
        return either(
            both(this.of(condition, true), this.#ends(then, env, wanted)),
            both(this.of(condition, false), this.#ends(otherwise, env, wanted))
        );
    }
}
function combine(parts: readonly Outcome[], join: typeof both, start: Outcome): Outcome {
    let result = start;
    for (const part of parts) result = join(result, part);
    return result;
}
export function blockOf(statement: ts.Statement): readonly ts.Statement[] {
    return ts.isBlock(statement) ? statement.statements : [statement];
}
export function isCallback(value: Value): value is FunctionValue {
    return value.kind === 'function' && isFunction(value.node);
}
