import ts from 'typescript';
import type { Call } from '@ade/contracts';
import { blockOf, type Conditions } from './conditions.js';
import type { Resolver } from './resolver.js';
import {
    absent,
    bare,
    calleeName,
    isFunction,
    keyOf,
    literalOf,
    namesIn,
    namesOf,
    nowhere,
    open,
    type CodeValue,
    type Env,
    type FunctionValue,
    type SetterValue,
    type StateValue,
    type Value,
} from './values.js';
import type { Wordings } from './wording.js';

/** The value that an event brings along. */
const EVENT = '$event';
/** A change of what a component keeps. */
export interface Change {
    readonly key: string;
    readonly path: readonly string[];
    // input: what the user entered. toggle: the opposite. Otherwise a value from the code, or null.
    readonly how: 'input' | 'toggle' | 'value';
    readonly value: string | null;
    // Leaves nothing behind, such as closing a dialog or clearing a field.
    readonly empty: boolean;
}
export interface Trace {
    readonly changes: Change[];
    readonly calls: Call[];
    readonly opens: string[];
}
const verbs = new Set(['get', 'post', 'put', 'patch', 'delete', 'head']);
const moves = new Set([
    'navigate',
    'push',
    'replace',
    'assign',
    'redirect',
    'redirectTo',
    'goto',
    'open',
]);
const senders = new Set(['fetch', 'request', 'axios', 'ky', '$fetch', 'ofetch', 'got']);
const navigators = /^use(?:Navigate|Navigation|Router|History|Location)$/u;
const MAX_DEPTH = 12;
export function emptyTrace(): Trace {
    return { changes: [], calls: [], opens: [] };
}
interface Frame {
    readonly env: Env;
    readonly depth: number;
    // Name of the field that the event comes from.
    readonly field: string | undefined;
    // Collects what the function returns.
    readonly returned: Value[] | undefined;
}

/** An address of the service itself. Links to other services are none. */
export function addressOf(text: string): string | undefined {
    const own = text.trim().replace(/^\{\}(?=\/)/u, '');
    return /^(?:\/(?!\/)|#\/)/u.test(own) ? own.replace(/(?<=.)[?].*$/su, '') : undefined;
}
/** Query and fragment do not choose the endpoint. */
function pathOf(text: string): string | undefined {
    const own = text.replace(/^https?:\/\/[^/]+/u, '');
    const address = addressOf(own)?.replace(/#.*$/su, '');
    // A part that is joined without a slash can only be a query.
    return address?.replace(/(?<=[^/])\{\}$/u, '');
}

/** Follows what happens when a control is used. Nothing is run. */
export class Tracer {
    constructor(
        private readonly resolver: Resolver,
        private readonly conditions: Conditions,
        private readonly wordings: Wordings
    ) {}
    of(handler: Value, field?: string): Trace {
        const trace = emptyTrace();
        const value = this.resolver.resolve(handler);
        const frame: Frame = { env: this.#env(value), depth: 0, field, returned: undefined };
        this.#run(value, [open(EVENT)], frame, trace);
        return trace;
    }
    #env(value: Value): Env {
        return value.kind === 'code' || value.kind === 'function' ? value.env : nowhere;
    }
    /** Something that is called with values. */
    #run(value: Value, values: readonly Value[], frame: Frame, trace: Trace): void {
        if (frame.depth > MAX_DEPTH) return;
        const [first = absent] = values;
        if (value.kind === 'setter') this.#set(value, first, frame, trace);
        if (value.kind === 'function') this.#enter(value, values, frame, trace);
        if (value.kind === 'code') this.#visit(value.node, { ...frame, env: value.env }, trace);
        if (value.kind === 'open') this.#move(value.names, values, trace);
    }
    #enter(called: FunctionValue, values: readonly Value[], frame: Frame, trace: Trace): void {
        const { body } = called.node;
        if (!body) return;
        const env = this.resolver.bind(called, values);
        const inner: Frame = { ...frame, env, depth: frame.depth + 1 };
        if (ts.isBlock(body)) this.#statements(body.statements, inner, trace);
        else {
            inner.returned?.push({ kind: 'code', node: body, env });
            this.#visit(body, inner, trace);
        }
    }
    #statements(statements: readonly ts.Statement[], frame: Frame, trace: Trace): boolean {
        for (const statement of statements)
            if (this.#statement(statement, frame, trace)) return true;
        return false;
    }
    /** True when nothing after the statement can run. */
    #statement(node: ts.Statement, frame: Frame, trace: Trace): boolean {
        const { env } = frame;
        if (ts.isReturnStatement(node)) {
            if (!node.expression) return true;
            frame.returned?.push({ kind: 'code', node: node.expression, env });
            this.#visit(node.expression, frame, trace);
            return true;
        }
        if (ts.isBlock(node)) return this.#statements(node.statements, frame, trace);
        if (ts.isIfStatement(node)) return this.#branch(node, frame, trace);
        if (ts.isSwitchStatement(node)) return this.#switch(node, frame, trace);
        ts.forEachChild(node, (child) => {
            this.#visit(child, frame, trace);
        });
        return ts.isThrowStatement(node);
    }
    #branch(node: ts.IfStatement, frame: Frame, trace: Trace): boolean {
        this.#visit(node.expression, frame, trace);
        const condition: Value = { kind: 'code', node: node.expression, env: frame.env };
        const can = this.conditions.of(condition, true) !== null;
        const cannot = this.conditions.of(condition, false) !== null;
        const ended = can && this.#statements(blockOf(node.thenStatement), frame, trace);
        const other = node.elseStatement;
        if (!cannot) return ended;
        const otherwise = other !== undefined && this.#statements(blockOf(other), frame, trace);
        return otherwise && (ended || !can);
    }
    #switch(node: ts.SwitchStatement, frame: Frame, trace: Trace): boolean {
        const { env } = frame;
        const value: Value = { kind: 'code', node: node.expression, env };
        const known = literalOf(this.resolver.resolve(value));
        let matched = known === undefined;
        for (const clause of node.caseBlock.clauses) {
            const label = ts.isCaseClause(clause)
                ? literalOf(this.resolver.of(clause.expression, env))
                : known;
            matched ||= label === known;
            if (!matched) continue;
            const ended = this.#statements(clause.statements, frame, trace);
            if (
                known !== undefined &&
                (ended || clause.statements.some((item) => ts.isBreakStatement(item)))
            )
                return ended;
        }
        return false;
    }

    #visit(node: ts.Node, frame: Frame, trace: Trace): void {
        // A function does nothing until somebody calls it.
        if (isFunction(node) || ts.isTypeNode(node)) return;
        if (ts.isStatement(node)) {
            this.#statement(node, frame, trace);
            return;
        }
        if (ts.isCallExpression(node)) {
            this.#call(node, frame, trace);
            return;
        }
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)
            this.#assign(node, frame, trace);
        ts.forEachChild(node, (child) => {
            this.#visit(child, frame, trace);
        });
    }
    /** `location.href = '/plans'` */
    #assign({ left, right }: ts.BinaryExpression, { env }: Frame, trace: Trace): void {
        const names = namesIn(left);
        if (!names.includes('location')) return;
        this.#open({ kind: 'code', node: right, env }, trace);
    }
    #open(value: Value, trace: Trace): void {
        const target = this.resolver.property(this.resolver.resolve(value), 'pathname');
        const named = this.resolver.resolve(target).kind === 'code' ? target : value;
        for (const { text } of this.wordings.of(named)) {
            const address = addressOf(text);
            if (address !== undefined) trace.opens.push(address);
        }
    }
    #move(names: readonly string[], values: readonly Value[], trace: Trace): void {
        const name = names.at(-1) ?? '';
        const [first, , third] = values;
        // `history.pushState(null, '', '/plans')`
        const target = /^(?:push|replace)State$/u.test(name) ? third : first;
        const known = target === third || moves.has(name) || names.some((n) => navigators.test(n));
        if (known && target) this.#open(target, trace);
    }

    #call(call: ts.CallExpression, frame: Frame, trace: Trace): void {
        const { env } = frame;
        const values = this.resolver.arguments(call, env);
        const callee = bare(call.expression);
        if (ts.isPropertyAccessExpression(callee)) this.#visit(callee.expression, frame, trace);
        for (const argument of call.arguments) this.#visit(argument, frame, trace);
        if (this.#request(call, env, trace) || this.#navigates(callee, env, values, trace)) return;
        const value = this.resolver.of(call.expression, env);
        if (value.kind === 'setter' || value.kind === 'function') {
            this.#run(value, values, { ...frame, returned: undefined }, trace);
            return;
        }
        if (this.#mutation(callee, values, frame, trace)) return;
        if (value.kind === 'open') this.#move(value.names, values, trace);
        // Whoever gets a function will call it some time, for example with an answer.
        for (const argument of values) {
            const given = this.resolver.resolve(argument);
            if (given.kind === 'function' || given.kind === 'setter')
                this.#run(given, [], { ...frame, returned: undefined }, trace);
        }
    }
    /** `const navigate = useNavigate()`, whether the hook is part of the project or not. */
    #navigates(callee: ts.Expression, env: Env, values: readonly Value[], trace: Trace): boolean {
        const root = ts.isPropertyAccessExpression(callee) ? bare(callee.expression) : callee;
        if (!ts.isIdentifier(root)) return false;
        let value: Value = { kind: 'code', node: root, env };
        for (let step = 0; step < 12; step++) {
            const node = value.kind === 'code' ? bare(value.node) : undefined;
            if (node && ts.isCallExpression(node) && navigators.test(calleeName(node))) {
                const [first] = values;
                if (first) this.#open(first, trace);
                return true;
            }
            const next = this.resolver.step(value);
            if (next === value) return false;
            value = next;
        }
        return false;
    }

    /** `fetch(url, { method })` and `client.post(url)` */
    #request(call: ts.CallExpression, env: Env, trace: Trace): boolean {
        const callee = bare(call.expression);
        const name = calleeName(call);
        const [first, second] = this.#sent(this.resolver.arguments(call, env));
        const verb = verbs.has(name) && ts.isPropertyAccessExpression(callee);
        // Helpers of the project are followed until they send something themselves.
        const own = this.resolver.of(call.expression, env).kind === 'function';
        if (!first || own || (!verb && !senders.has(name))) return false;
        const url = this.resolver.property(this.resolver.resolve(first), 'url');
        const written = this.resolver.resolve(url).kind === 'code';
        const named = name !== 'fetch' && !verb && written ? url : first;
        const method = verb ? name : this.#method(second ?? first);
        const base = ts.isPropertyAccessExpression(callee)
            ? this.#base(callee.expression, env)
            : '';
        let found = false;
        for (const { text } of this.wordings.of(named)) {
            const path = pathOf(/^\w+:\/\//u.test(text) ? text : base + text);
            if (path === undefined) continue;
            trace.calls.push({ method: method.toUpperCase(), path });
            found = true;
        }
        return found;
    }
    /** `fetch(new Request(url, { method }))` */
    #sent(values: readonly Value[]): readonly Value[] {
        const made = values[0] && this.resolver.resolve(values[0]);
        const node = made?.kind === 'code' ? made.node : undefined;
        if (made?.kind !== 'code' || !node || !ts.isNewExpression(node)) return values;
        if (node.expression.getText() !== 'Request') return values;
        return (node.arguments ?? []).map((item) => ({ ...made, node: item }));
    }
    #method(options: Value): string {
        const method = this.resolver.property(this.resolver.resolve(options), 'method');
        const text = this.wordings.of(method).map((item) => item.text);
        return text.find((item) => /^[a-z]+$/iu.test(item)) ?? 'GET';
    }
    /** `axios.create({ baseURL: '/api' })` */
    #base(node: ts.Expression, env: Env): string {
        const client = this.resolver.of(node, env);
        if (client.kind !== 'code' || !ts.isCallExpression(client.node)) return '';
        const [first] = client.node.arguments;
        if (!first) return '';
        const config = this.resolver.of(first, client.env);
        const names = ['baseURL', 'prefixUrl', 'baseUrl'];
        const texts = names.map((key) => this.wordings.single(this.resolver.property(config, key)));
        const base = texts.find((item) => item !== undefined && addressOf(item) !== undefined);
        return base?.replace(/\/$/u, '') ?? '';
    }
    /** `useMutation({ mutationFn, onSuccess }).mutate(values)` */
    #mutation(
        callee: ts.Expression,
        values: readonly Value[],
        frame: Frame,
        trace: Trace
    ): boolean {
        if (
            !ts.isPropertyAccessExpression(callee) ||
            !/^mutate(?:Async)?$|^trigger$/u.test(callee.name.text)
        )
            return false;
        const hook = this.resolver.of(callee.expression, frame.env);
        if (hook.kind !== 'code' || !ts.isCallExpression(hook.node)) return false;
        const given = this.resolver
            .arguments(hook.node, hook.env)
            .map((v) => this.resolver.resolve(v));
        const parts = given.flatMap((value) =>
            value.kind === 'code'
                ? ['mutationFn', 'onSuccess', 'onSettled'].map((key) =>
                      this.resolver.property(value, key)
                  )
                : [value]
        );
        for (const part of parts) {
            const run = this.resolver.resolve(part);
            if (run.kind === 'function')
                this.#run(run, values, { ...frame, returned: undefined }, trace);
        }
        return parts.length > 0;
    }

    /** `setTitle(event.target.value)`, `setForm({ ...form, title })` and `dispatch({ type })` */
    #set({ state, reducer }: SetterValue, given: Value, frame: Frame, trace: Trace): void {
        const update = reducer ? this.resolver.resolve(reducer) : this.resolver.resolve(given);
        if (update.kind !== 'function') {
            this.#expand(update, state, frame, trace);
            return;
        }
        const returned: Value[] = [];
        const values = reducer ? [state, given] : [state];
        const depth = frame.depth + 1;
        if (depth < MAX_DEPTH)
            this.#enter(update, values, { ...frame, depth, returned }, emptyTrace());
        for (const value of returned) this.#expand(value, state, frame, trace);
    }
    #expand(value: Value, state: StateValue, frame: Frame, trace: Trace): void {
        const found = this.resolver.resolve(value);
        if (found.kind === 'state' && found.key === state.key) return;
        const node = found.kind === 'code' ? found.node : undefined;
        if (found.kind === 'code' && node && ts.isConditionalExpression(node)) {
            for (const inner of [node.whenTrue, node.whenFalse])
                this.#expand({ ...found, node: inner }, state, frame, trace);
            return;
        }
        if (
            found.kind === 'code' &&
            node &&
            ts.isObjectLiteralExpression(node) &&
            node.properties.length > 0
        ) {
            this.#properties(found, node, state, frame, trace);
            return;
        }
        trace.changes.push({ key: state.key, path: state.path, ...this.#how(found, state) });
    }
    #properties(
        value: CodeValue,
        node: ts.ObjectLiteralExpression,
        state: StateValue,
        frame: Frame,
        trace: Trace
    ): void {
        for (const item of node.properties) {
            // `{ ...old, ...change }`
            if (ts.isSpreadAssignment(item)) {
                const spread = this.resolver.of(item.expression, value.env);
                const known = spread.kind === 'code' && ts.isObjectLiteralExpression(spread.node);
                if (known) this.#expand(spread, state, frame, trace);
                continue;
            }
            const key = this.#key(item.name, value.env, frame);
            if (key === undefined) continue;
            const inner = ts.isPropertyAssignment(item)
                ? { ...value, node: item.initializer }
                : ts.isShorthandPropertyAssignment(item)
                  ? { ...value, node: item.name }
                  : undefined;
            if (inner) this.#expand(inner, { ...state, path: [...state.path, key] }, frame, trace);
        }
    }
    #key(name: ts.PropertyName | undefined, env: Env, { field }: Frame): string | undefined {
        if (!name || !ts.isComputedPropertyName(name)) return keyOf(name);
        const value = this.resolver.of(name.expression, env);
        // `[event.target.name]`
        return literalOf(value) ?? (namesOf(value)[0] === EVENT ? field : undefined);
    }
    #how(value: Value, state: StateValue): Pick<Change, 'how' | 'value' | 'empty'> {
        const literal = literalOf(value);
        const kind = value.kind === 'code' ? value.node.kind : undefined;
        const word = kind === ts.SyntaxKind.TrueKeyword ? 'true' : null;
        const blank =
            value.kind === 'absent' ||
            literal === '' ||
            kind === ts.SyntaxKind.NullKeyword ||
            kind === ts.SyntaxKind.FalseKeyword;
        if (literal !== undefined || word !== null || blank)
            return { how: 'value', value: literal ?? word, empty: blank };
        const names = this.#sources(value, 0);
        if (names.includes(EVENT)) return { how: 'input', value: null, empty: false };
        const turned = value.kind === 'code' && ts.isPrefixUnaryExpression(value.node);
        const own = turned && names.includes(state.key);
        return { how: own ? 'toggle' : 'value', value: null, empty: false };
    }
    /** What a value is made of: the event, or states by their keys. */
    #sources(value: Value, depth: number): readonly string[] {
        const found = this.resolver.resolve(value);
        if (found.kind === 'state') return [found.key];
        if (found.kind === 'open') return found.names.slice(0, 1);
        if (found.kind !== 'code' || depth > 6) return [];
        const { env } = found;
        const names: string[] = [];
        const visit = (node: ts.Node): void => {
            if (isFunction(node)) return;
            const inner = ts.isIdentifier(node) || ts.isPropertyAccessExpression(node);
            if (inner && node !== found.node)
                names.push(...this.#sources({ kind: 'code', node, env }, depth + 1));
            else ts.forEachChild(node, visit);
        };
        visit(found.node);
        return names;
    }
}
