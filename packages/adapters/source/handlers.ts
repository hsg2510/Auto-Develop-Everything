import ts from 'typescript';
import type { Need } from '@ade/contracts';
import { CheckReader, type Rule } from './checks.js';
import { blockOf, type Conditions } from './conditions.js';
import { effectsOf, isSql, type Effect } from './entities.js';
import type { Resolver } from './resolver.js';
import { Refusals, type Refusal } from './refusals.js';
import { SchemaReader } from './schemas.js';
import { Settings } from './settings.js';
import {
    bare,
    calleeName,
    isFunction,
    literalOf,
    namesIn,
    namesOf,
    open,
    type Env,
    type FunctionValue,
    type Value,
} from './values.js';

/** What a server asks for before it answers, and what it does then. */
export interface Duties {
    readonly needs: Need[];
    readonly rules: Rule[];
    readonly effects: Effect[];
}
export interface Block {
    readonly statements: readonly ts.Statement[];
    readonly env: Env;
}
/** An address of the server with everything that runs before it answers. */
export interface Offer {
    readonly method: string;
    readonly path: string;
    readonly node: ts.Node;
    readonly parts: readonly (Value | Block)[];
    readonly needs: readonly Need[];
}
interface Frame {
    readonly env: Env;
    readonly method: string;
    readonly stack: readonly ts.Node[];
    readonly duties: Duties;
}
const verbs: readonly (readonly [RegExp, Effect['effect']])[] = [
    [/^(?:insert|create|add|push|unshift|append)(?:One|Many|Row)?$/u, 'create'],
    [/^(?:update|patch|put|assign|replace|upsert|set|save)(?:One|Many|Row)?$/u, 'update'],
    [/^(?:delete|remove|destroy|splice|clear)(?:One|Many|Row|By\w+)?$/u, 'delete'],
    [
        /^(?:find|get|select|list|all|query|count|filter|values|some|has|map|entries|by|where)(?:[A-Z]\w*)?$/u,
        'read',
    ],
];
const access = new Set<Need['kind']>(['role', 'permission', 'session', 'flag']);
// Whether something new is stored depends on the request.
const storing = /^(?:set|save|upsert)/u;
const MAX_DEPTH = 8;

function plain(name: string): string {
    return name
        .toLowerCase()
        .replaceAll(/[^\p{L}\p{N}]/gu, '')
        .replace(/ies$/u, 'y')
        .replace(/(?<=s|x|ch|sh)es$|(?<!s)s$/u, '');
}
function add<T>(list: T[], items: readonly T[]): void {
    const known = new Set(list.map((item) => JSON.stringify(item)));
    for (const item of items) {
        const key = JSON.stringify(item);
        if (!known.has(key)) list.push(item);
        known.add(key);
    }
}
/** Follows a request through the functions that handle it. */
export class HandlerReader {
    readonly #entities: ReadonlyMap<string, string>;
    readonly #schemas: SchemaReader;
    readonly #checks: CheckReader;
    readonly #refusals: Refusals;
    // On a server nothing is chosen on a page.
    readonly #settings = new Settings([]);
    constructor(
        private readonly resolver: Resolver,
        private readonly conditions: Conditions,
        entities: readonly string[]
    ) {
        this.#entities = new Map(entities.map((name) => [plain(name), name]));
        this.#schemas = new SchemaReader(resolver);
        this.#checks = new CheckReader(resolver);
        this.#refusals = new Refusals(resolver);
    }
    read(parts: readonly (Value | Block)[], method: string): Duties {
        const duties: Duties = { needs: [], rules: [], effects: [] };
        for (const part of parts) {
            if ('statements' in part)
                this.#statements(part.statements, { env: part.env, method, stack: [], duties });
            else this.value(part, method, duties);
        }
        return duties;
    }
    value(part: Value, method: string, duties: Duties): void {
        const found = this.resolver.resolve(part);
        if (found.kind === 'function') {
            this.#enter(found, [], { env: found.env, method, stack: [], duties });
            return;
        }
        if (found.kind !== 'code') return;
        const rules = this.#schemas.object(found);
        if (rules) add(duties.rules, rules);
        for (const item of this.resolver.items(found) ?? []) this.value(item, method, duties);
        // `wrap(async (request) => …)`
        if (ts.isCallExpression(found.node) && !rules)
            for (const argument of this.resolver.arguments(found.node, found.env))
                this.value(argument, method, duties);
    }
    #enter(called: FunctionValue, values: readonly Value[], frame: Frame): void {
        const { node } = called;
        const { stack } = frame;
        if (!node.body || stack.length > MAX_DEPTH || stack.includes(node)) return;
        const env = this.resolver.bind(called, values);
        const inner = { ...frame, env, stack: [...stack, node] };
        if (ts.isBlock(node.body)) this.#statements(node.body.statements, inner);
        else this.#visit(node.body, inner);
    }
    #statements(statements: readonly ts.Statement[], frame: Frame): void {
        for (const [index, statement] of statements.entries()) {
            const [next] = statements.slice(index + 1);
            if (ts.isIfStatement(statement) && next) this.#passed(statement, next, frame);
            this.#statement(statement, frame);
        }
    }
    #statement(node: ts.Statement, frame: Frame): void {
        if (ts.isIfStatement(node)) this.#branch(node, frame);
        else if (ts.isBlock(node)) this.#statements(node.statements, frame);
        else if (ts.isForOfStatement(node))
            for (const env of this.resolver.each(node, frame.env).slice(0, 20))
                this.#statements(blockOf(node.statement), { ...frame, env });
        else
            ts.forEachChild(node, (child) => {
                this.#visit(child, frame);
            });
    }
    /** `if (fits(title)) return title; throw bad()` */
    #passed(node: ts.IfStatement, next: ts.Statement, { env, duties }: Frame): void {
        const [last] = blockOf(node.thenStatement).slice(-1);
        const ends = ts.isThrowStatement(next) || ts.isReturnStatement(next);
        if (!last || !ts.isReturnStatement(last) || node.elseStatement || !ends) return;
        if (this.#refusals.of(last, env) || this.#refusals.of(next, env) !== 'input') return;
        add(duties.rules, this.#checks.demand(node.expression, env));
    }
    #branch({ expression, thenStatement, elseStatement }: ts.IfStatement, frame: Frame): void {
        this.#visit(expression, frame);
        if (!this.#refused(expression, true, thenStatement, frame))
            this.#statements(blockOf(thenStatement), frame);
        if (elseStatement && !this.#refused(expression, false, elseStatement, frame))
            this.#statements(blockOf(elseStatement), frame);
    }
    /** Notes what a request needs when it is refused while the condition has this truth. */
    #refused(node: ts.Expression, holds: boolean, answer: ts.Node, frame: Frame): boolean {
        const { env, duties } = frame;
        const condition: Value = { kind: 'code', node, env };
        // A guard that is switched off for this endpoint asks for nothing.
        if (this.conditions.of(condition, holds) === null) return true;
        const refusal = this.#refusals.of(answer, env);
        if (refusal === 'input')
            add(
                duties.rules,
                holds ? this.#checks.refusal(node, env) : this.#checks.demand(node, env)
            );
        else if (refusal) add(duties.needs, this.#needs(condition, refusal, !holds));
        return refusal !== undefined;
    }
    /** `fits(title) ? save(title) : refuse()` and `fits(title) || refuse()` */
    #chosen(node: ts.Node, frame: Frame): void {
        if (ts.isConditionalExpression(node)) {
            this.#refused(node.condition, true, node.whenTrue, frame);
            this.#refused(node.condition, false, node.whenFalse, frame);
        }
        if (!ts.isBinaryExpression(node)) return;
        const { left, right, operatorToken } = node;
        const { kind } = operatorToken;
        if (kind === ts.SyntaxKind.BarBarToken) this.#refused(left, false, right, frame);
        if (kind === ts.SyntaxKind.AmpersandAmpersandToken) this.#refused(left, true, right, frame);
    }
    #needs(condition: Value, refusal: Refusal, wanted: boolean): readonly Need[] {
        const needs = this.#settings.needs(this.conditions.of(condition, wanted) ?? []);
        const known = needs.filter(({ kind }) => access.has(kind));
        if (refusal === 'login' && known.length === 0)
            return [{ kind: 'session', name: 'user', value: null, negated: false }];
        // A record that does not exist asks for no right.
        return refusal === 'hidden' ? known : needs;
    }
    #visit(node: ts.Node, frame: Frame): void {
        if (isFunction(node) || ts.isTypeNode(node)) return;
        if (ts.isStatement(node)) {
            this.#statement(node, frame);
            return;
        }
        this.#query(node, frame);
        if (ts.isCallExpression(node)) {
            this.#call(node, frame);
            return;
        }
        this.#chosen(node, frame);
        if (ts.isBinaryExpression(node)) this.#assign(node, frame);
        if (ts.isDeleteExpression(node)) this.#touch(node.expression, 'delete', frame);
        ts.forEachChild(node, (child) => {
            this.#visit(child, frame);
        });
    }
    /** A statement of SQL, wherever it stands or is named. */
    #query(node: ts.Node, { env, duties }: Frame): void {
        const written = ts.isStringLiteralLike(node) || ts.isTemplateExpression(node);
        const text = written ? node.getText().slice(1, -1) : this.#constant(node, env);
        if (text !== undefined && isSql(text))
            add(
                duties.effects,
                effectsOf(text).map((e) => this.#known(e))
            );
    }
    #constant(node: ts.Node, env: Env): string | undefined {
        if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return undefined;
        const found = this.resolver.of(node, env);
        if (found.kind !== 'code') return undefined;
        // `const insert = database.prepare('INSERT INTO …')`
        const inner = ts.isCallExpression(found.node) ? found.node.arguments[0] : found.node;
        if (!inner) return undefined;
        const written = ts.isStringLiteralLike(inner) || ts.isTemplateExpression(inner);
        return written ? inner.getText().slice(1, -1) : undefined;
    }
    #known({ entity, effect }: Effect): Effect {
        return { entity: this.#entities.get(plain(entity)) ?? entity, effect };
    }
    #call(call: ts.CallExpression, frame: Frame): void {
        const { env, duties } = frame;
        const callee = bare(call.expression);
        const values = this.resolver.arguments(call, env);
        if (ts.isPropertyAccessExpression(callee)) this.#visit(callee.expression, frame);
        for (const argument of call.arguments) this.#visit(argument, frame);
        const checks = /^(?:safe)?parse(?:Async)?$|^validate$|^check$/u.test(calleeName(call));
        const schema = ts.isPropertyAccessExpression(callee) ? callee.expression : undefined;
        const rules =
            checks && schema
                ? this.#schemas.object({ kind: 'code', node: schema, env })
                : undefined;
        if (rules) add(duties.rules, rules);
        for (const value of checks ? values : [])
            add(duties.rules, this.#schemas.object(value) ?? []);
        if (rules !== undefined || this.#touches(call, callee, frame)) return;
        this.#readers(values, frame);
        const run = this.resolver.function(call, env);
        if (run) this.#enter(run.called, run.values, frame);
        else
            for (const value of values) {
                const given = this.resolver.resolve(value);
                if (given.kind === 'function') this.#enter(given, [], frame);
            }
    }
    /** `read(body, { title: text(40) })`, where a function checks each field. */
    #readers(values: readonly Value[], { duties, ...frame }: Frame): void {
        const own: Duties = { needs: [], rules: [], effects: [] };
        for (const [key, value] of values.flatMap((item) => [...this.resolver.entries(item)])) {
            const check = this.resolver.resolve(value);
            if (check.kind === 'function' && check.node.parameters.length > 0)
                this.#enter(check, [open('body', key)], { ...frame, duties: own });
        }
        add(duties.rules, own.rules);
    }
    /** `database.plans.insert(plan)` and `prisma.plan.create({ data })` */
    #touches(call: ts.CallExpression, callee: ts.Expression, frame: Frame): boolean {
        const name = calleeName(call);
        const found = verbs.find(([pattern]) => pattern.test(name))?.[1];
        const [first] = call.arguments;
        if (!found) return false;
        const effect = frame.method === 'POST' && storing.test(name) ? 'create' : found;
        const subject = ts.isPropertyAccessExpression(callee) ? callee.expression : undefined;
        if (name === 'assign') return first !== undefined && this.#touch(first, 'update', frame);
        if (subject && this.#touch(subject, effect, frame)) return true;
        const target = first && this.#tableIn(first, frame.env);
        if (target === undefined) return false;
        add(frame.duties.effects, [{ entity: target, effect }]);
        return true;
    }
    /** `insert('plans', plan)` and `insert(plans)` */
    #tableIn(node: ts.Expression, env: Env): string | undefined {
        const literal = literalOf(this.resolver.of(node, env));
        const name = literal ?? (ts.isIdentifier(node) ? node.text : undefined);
        return name === undefined ? undefined : this.#entities.get(plain(name));
    }
    #touch(node: ts.Expression, effect: Effect['effect'], { env, duties }: Frame): boolean {
        const entity = this.#entityOf(node, env);
        if (entity !== undefined) add(duties.effects, [{ entity, effect }]);
        return entity !== undefined;
    }
    /** The table that a value comes from, by any name on the way there. */
    #entityOf(node: ts.Expression, env: Env): string | undefined {
        let value: Value = { kind: 'code', node, env };
        for (let step = 0; step < 12; step++) {
            const inner = value.kind === 'code' ? bare(value.node) : undefined;
            const literals =
                inner && (ts.isCallExpression(inner) || ts.isNewExpression(inner))
                    ? (inner.arguments ?? []).flatMap((item) =>
                          ts.isStringLiteralLike(item) ? [item.text] : []
                      )
                    : [];
            const names = inner ? namesIn(inner) : namesOf(value);
            const found = [...names, ...literals]
                .map((name) => this.#entities.get(plain(name)))
                .find(Boolean);
            if (found !== undefined) return found;
            const next = this.resolver.step(value);
            if (next === value) return undefined;
            value = next;
        }
        return undefined;
    }
    /** `plan.status = 'done'` and `store.plans = store.plans.filter(…)` */
    #assign({ left, operatorToken, right }: ts.BinaryExpression, frame: Frame): void {
        const { kind } = operatorToken;
        const target = bare(left);
        if (kind < ts.SyntaxKind.FirstAssignment || kind > ts.SyntaxKind.LastAssignment) return;
        if (!ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target)) return;
        const name = ts.isPropertyAccessExpression(target) ? target.name.text : '';
        if (!this.#entities.has(plain(name))) {
            this.#touch(target.expression, 'update', frame);
            return;
        }
        const value = bare(right);
        const removes = ts.isCallExpression(value) && calleeName(value) === 'filter';
        const adds = ts.isArrayLiteralExpression(value);
        this.#touch(target, removes ? 'delete' : adds ? 'create' : 'update', frame);
    }
}
