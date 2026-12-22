import ts from 'typescript';
import { ClassReader } from './classes.js';
import { Loader, Providers } from './modules.js';
import type { Code } from './program.js';
import {
    absent,
    bare,
    calleeName,
    Env,
    isFunction,
    keyOf,
    listOf,
    literalOf,
    namesIn,
    namesOf,
    nowhere,
    open,
    ownerOf,
    returnsOf,
    text,
    type CodeValue,
    type FunctionValue,
    type StateValue,
    type Value,
} from './values.js';

const MAX_STEPS = 60;
const states = new Set(['useState', 'useReducer', 'useActionState', 'useOptimistic']);
const wrappers = new Set(['memo', 'forwardRef', 'observer', 'useCallback', 'useEvent']);
const sameList = new Set(['toSorted', 'sort', 'slice', 'reverse', 'toReversed', 'concat']);

/** The signatures of an overloaded function come before the function itself. */
function wholeOf(declarations: readonly ts.Declaration[]): ts.Declaration | undefined {
    const whole = declarations.find((item) => isFunction(item) && item.body !== undefined);
    return whole ?? declarations[0];
}
interface Loop {
    readonly items: ts.Expression;
    readonly bind: (item: Value, env: Env) => Env;
}

/** Follows names, properties and calls to where a value is written. */
export class Resolver {
    readonly #states = new Map<string, StateValue>();
    readonly #calls = new Map<ts.Node, Map<number, Value | undefined>>();
    readonly #classes: ClassReader;
    readonly #loader: Loader;
    readonly #providers: Providers;
    constructor(readonly code: Code) {
        this.#classes = new ClassReader(code);
        this.#loader = new Loader(code);
        this.#providers = new Providers(code);
    }

    of(node: ts.Expression, env: Env): Value {
        return this.resolve({ kind: 'code', node, env });
    }
    resolve(value: Value): Value {
        let current = value;
        for (let step = 0; step < MAX_STEPS; step++) {
            const next = this.step(current);
            if (next === current) return current;
            current = next;
        }
        return open(...namesOf(value));
    }
    /** One step towards the place where the value is written. The value itself once it is there. */
    step(value: Value): Value {
        if (value.kind !== 'code') return value;
        const { env } = value;
        const node = bare(value.node);
        if (ts.isIdentifier(node)) return this.#name(node, env);
        if (ts.isPropertyAccessExpression(node)) return this.#property(node, env);
        if (ts.isElementAccessExpression(node)) return this.#element(node, env);
        if (isFunction(node)) return { kind: 'function', node, env };
        const made = ts.isCallExpression(node)
            ? this.#called(node, env)
            : ts.isBinaryExpression(node)
              ? this.#fallback(node, env)
              : undefined;
        return made ?? (node === value.node ? value : { ...value, node });
    }
    /** `limits.min ?? 1`, as soon as it is known whether there is a limit. */
    #fallback({ left, operatorToken, right }: ts.BinaryExpression, env: Env): Value | undefined {
        if (operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) return undefined;
        const found = this.of(left, env);
        if (found.kind === 'absent') return { kind: 'code', node: right, env };
        return literalOf(found) === undefined ? undefined : found;
    }
    #name(node: ts.Identifier, env: Env): Value {
        if (node.text === 'undefined') return absent;
        const symbol = this.code.symbolOf(node);
        if (!symbol) return open(node.text);
        return env.get(symbol) ?? this.declared(symbol, env) ?? open(node.text);
    }
    declared(symbol: ts.Symbol, from: Env): Value | undefined {
        const declaration = wholeOf(symbol.declarations ?? []);
        if (!declaration) return undefined;
        const owner = ownerOf(declaration);
        const env = owner ? (from.within(owner) ?? from) : nowhere;
        if (isFunction(declaration)) return { kind: 'function', node: declaration, env };
        if (ts.isBindingElement(declaration)) return this.#bound(declaration, env);
        if (ts.isSourceFile(declaration)) return this.#loader.json(declaration);
        if (ts.isEnumMember(declaration) || ts.isPropertyAssignment(declaration))
            return declaration.initializer && { kind: 'code', node: declaration.initializer, env };
        if (ts.isExportAssignment(declaration))
            return { kind: 'code', node: declaration.expression, env };
        if (!ts.isVariableDeclaration(declaration) || !declaration.initializer) return undefined;
        // A variable that is assigned later has no single value.
        const fixed = (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0;
        return fixed ? { kind: 'code', node: declaration.initializer, env } : undefined;
    }
    #property(node: ts.PropertyAccessExpression, env: Env): Value {
        const { expression, name } = node;
        if (expression.kind === ts.SyntaxKind.ThisKeyword)
            return this.#classes.own(node, env) ?? open(name.text);
        if (ts.isIdentifier(expression) && this.#loader.isNamespace(expression)) {
            const symbol = this.code.symbolOf(name);
            return (symbol && this.declared(symbol, nowhere)) ?? open(expression.text, name.text);
        }
        const shared = this.#classes.shared(expression, name.text);
        return shared ?? this.property(this.of(expression, env), name.text);
    }

    /** `const { a } = b` and `const [a, setA] = useState()`. */
    #bound(element: ts.BindingElement, env: Env): Value | undefined {
        const { parent: pattern } = element;
        const owner = pattern.parent;
        const outer = ts.isVariableDeclaration(owner)
            ? owner.initializer && this.of(owner.initializer, env)
            : ts.isBindingElement(owner)
              ? this.#bound(owner, env)
              : undefined;
        if (!outer) return undefined;
        const whole = this.resolve(outer);
        if (ts.isObjectBindingPattern(pattern))
            return element.dotDotDotToken
                ? this.#rest(pattern, whole)
                : this.#picked(element, whole, env);
        return this.#entry(whole, pattern.elements.indexOf(element), element);
    }
    #picked(element: ts.BindingElement, value: Value, env: Env): Value | undefined {
        const key = keyOf(element.propertyName ?? element.name);
        if (key === undefined) return undefined;
        const found = this.property(value, key);
        const missing = element.initializer !== undefined && this.resolve(found).kind === 'absent';
        return missing ? { kind: 'code', node: element.initializer, env } : found;
    }
    #rest({ elements }: ts.ObjectBindingPattern, whole: Value): Value {
        if (whole.kind !== 'bag') return whole;
        const taken = new Set(elements.map((item) => keyOf(item.propertyName ?? item.name)));
        return { ...whole, items: new Map([...whole.items].filter(([key]) => !taken.has(key))) };
    }
    #entry(value: Value, index: number, element: ts.BindingElement): Value | undefined {
        const call = value.kind === 'code' && ts.isCallExpression(value.node) && value.node;
        if (value.kind === 'code' && call !== false && states.has(calleeName(call)))
            return this.#state(call, value.env, index, element);
        const item = this.items(value)?.[index];
        // `const [busy, start] = useTransition()`
        return item ?? open(keyOf(element.name) ?? String(index));
    }
    #state(
        call: ts.CallExpression,
        env: Env,
        index: number,
        element: ts.BindingElement
    ): Value | undefined {
        const name = calleeName(call);
        const action = name === 'useActionState';
        const [one, two] = call.arguments;
        if (action && index === 1 && one) return this.of(one, env);
        const [first] = element.parent.elements;
        const label = first && ts.isBindingElement(first) ? keyOf(first.name) : undefined;
        if (index > 1) return undefined;
        const key = [call.getSourceFile().fileName, call.pos, env.id].join(':');
        const start = name === 'useReducer' || action ? two : one;
        const initial = start && this.#initial(start, env);
        const state: StateValue = this.#states.get(key) ?? {
            kind: 'state',
            key,
            name: label ?? '',
            path: [],
            initial,
        };
        this.#states.set(key, state);
        if (index === 0) return state;
        const reducer = name === 'useReducer' && one ? { reducer: this.of(one, env) } : {};
        return { kind: 'setter', state, ...reducer };
    }
    #initial(node: ts.Expression, env: Env): Value {
        const value = this.of(node, env);
        // `useState(() => read())` calls the function once.
        return value.kind === 'function' ? (this.result(value, []) ?? value) : value;
    }

    /** A property of a value, wherever it is written. */
    property(value: Value, name: string): Value {
        switch (value.kind) {
            case 'bag': {
                return value.items.get(name) ?? absent;
            }
            case 'state': {
                return { ...value, path: [...value.path, name] };
            }
            case 'open': {
                return open(...value.names, name);
            }
            case 'code': {
                return this.#member(value, name) ?? open(...namesIn(value.node), name);
            }
            case 'function':
            case 'setter':
            case 'slot':
            case 'absent': {
                return open(name);
            }
        }
    }
    #member({ node, env }: CodeValue, name: string): Value | undefined {
        if (ts.isNewExpression(node)) return this.#classes.member(node, env, name);
        if (!ts.isObjectLiteralExpression(node)) return undefined;
        // What nobody knows does not hide what is written.
        let unknown: Value = absent;
        for (const item of node.properties.toReversed()) {
            if (ts.isSpreadAssignment(item)) {
                const found = this.#spread(this.of(item.expression, env), name);
                if (found?.kind === 'absent') continue;
                if (found) return found;
                unknown = open(...namesIn(item.expression), name);
            } else if (keyOf(item.name) !== name) continue;
            else if (ts.isPropertyAssignment(item))
                return { kind: 'code', node: item.initializer, env };
            else if (ts.isShorthandPropertyAssignment(item)) return this.#name(item.name, env);
            else if (ts.isMethodDeclaration(item)) return { kind: 'function', node: item, env };
        }
        return unknown;
    }
    /** `...(body ? { body } : {})`. Undefined when nobody knows what is spread. */
    #spread(value: Value, name: string): Value | undefined {
        if (value.kind !== 'code')
            return value.kind === 'open' ? undefined : this.property(value, name);
        const { node, env } = value;
        const parts = ts.isConditionalExpression(node)
            ? [node.whenTrue, node.whenFalse]
            : ts.isBinaryExpression(node)
              ? [node.right]
              : undefined;
        if (!parts)
            return ts.isObjectLiteralExpression(node) ? this.property(value, name) : undefined;
        const found = parts.map((part) => this.#spread(this.of(part, env), name));
        return found.find((part) => part?.kind !== 'absent') ?? absent;
    }
    #element({ expression, argumentExpression }: ts.ElementAccessExpression, env: Env): Value {
        const base = this.of(expression, env);
        const literal = literalOf(this.of(argumentExpression, env));
        if (literal === undefined) return open(...namesOf(base), '{}');
        return this.items(base)?.[Number(literal)] ?? this.property(base, literal);
    }

    /** What a call stands for. The same call in the same place always gives the same answer. */
    #called(call: ts.CallExpression, env: Env): Value | undefined {
        const known = this.#calls.get(call) ?? new Map<number, Value | undefined>();
        this.#calls.set(call, known);
        if (!known.has(env.id)) {
            // A function that calls itself has no single value.
            known.set(env.id, undefined);
            known.set(env.id, this.#call(call, env));
        }
        return known.get(env.id);
    }
    #call(call: ts.CallExpression, env: Env): Value | undefined {
        const name = calleeName(call);
        const [first] = call.arguments;
        if (states.has(name)) return undefined;
        if (first) {
            if (wrappers.has(name)) return this.of(first, env);
            if (name === 'lazy' || name === 'dynamic') return this.#lazy(first, env);
            if (name === 'useContext' || name === 'use') {
                const provided = this.#providers.of(first);
                return provided && this.resolve(provided);
            }
        }
        const called = this.function(call, env);
        return called && this.result(called.called, called.values);
    }
    /** The function that a call runs, as far as the project contains it. */
    function(
        call: ts.CallExpression,
        env: Env
    ): { readonly called: FunctionValue; readonly values: readonly Value[] } | undefined {
        const [first] = call.arguments;
        const memo = calleeName(call) === 'useMemo';
        const called = memo && first ? this.of(first, env) : this.of(call.expression, env);
        if (called.kind !== 'function') return undefined;
        return { called, values: memo ? [] : this.#complete(called, call, env) };
    }
    arguments(call: ts.CallExpression, env: Env): readonly Value[] {
        return call.arguments.flatMap((node): readonly Value[] =>
            ts.isSpreadElement(node)
                ? (this.items({ kind: 'code', node: node.expression, env }) ?? [open('{}')])
                : [{ kind: 'code', node, env }]
        );
    }
    /** What a call leaves out is missing, and not merely unknown. */
    #complete({ node }: FunctionValue, call: ts.CallExpression, env: Env): readonly Value[] {
        const values = this.arguments(call, env);
        if (call.arguments.some((item) => ts.isSpreadElement(item))) return values;
        const left = node.parameters.slice(values.length);
        return [...values, ...left.filter((item) => !item.dotDotDotToken).map(() => absent)];
    }
    #lazy(node: ts.Expression, env: Env): Value | undefined {
        const load = this.of(node, env);
        const made = load.kind === 'function' ? this.result(load, []) : undefined;
        const symbol = made?.kind === 'code' ? this.#loader.exported(made.node) : undefined;
        return symbol && this.declared(symbol, nowhere);
    }
    /** What a function returns when it has only one way to end. */
    result(called: FunctionValue, values: readonly Value[]): Value | undefined {
        const { body } = called.node;
        if (!body) return undefined;
        const only = ts.isBlock(body) ? returnsOf(body) : [];
        const node = ts.isBlock(body)
            ? only.length === 1 && only[0]?.parent === body
                ? only[0].expression
                : undefined
            : body;
        return node && { kind: 'code', node, env: this.bind(called, values) };
    }
    /** Gives the parameters of a function their values. */
    bind({ node, env }: FunctionValue, values: readonly Value[]): Env {
        const inner = new Env(env, node);
        for (const [index, { name, initializer, dotDotDotToken }] of node.parameters.entries()) {
            const rest = values.length > index ? listOf(values.slice(index)) : undefined;
            const given = dotDotDotToken ? rest : values[index];
            const missing = given === undefined || this.resolve(given).kind === 'absent';
            const value =
                missing && initializer
                    ? ({ kind: 'code', node: initializer, env: inner } as const)
                    : given;
            if (value) this.#assign(name, value, inner);
        }
        return inner;
    }
    #assign(name: ts.BindingName, value: Value, env: Env): void {
        if (ts.isIdentifier(name)) {
            env.set(this.code.symbolOf(name), value);
            return;
        }
        const whole = this.resolve(value);
        for (const [index, element] of name.elements.entries()) {
            if (!ts.isBindingElement(element)) continue;
            const part = ts.isArrayBindingPattern(name)
                ? this.#part(whole, index)
                : element.dotDotDotToken
                  ? this.#rest(name, whole)
                  : this.#picked(element, whole, env);
            if (part) this.#assign(element.name, part, env);
        }
    }
    #part(whole: Value, index: number): Value | undefined {
        if (whole.kind === 'bag') return this.property(whole, String(index));
        return this.items(whole)?.[index];
    }

    /** Values of the loops around a node, once for every time that it is reached. */
    rounds(node: ts.Node): readonly Env[] {
        const { parent } = node;
        if (ts.isSourceFile(parent)) return [nowhere];
        const outer = this.rounds(parent);
        const list = this.#repeated(node, parent);
        if (!list) return outer;
        return outer.flatMap((env) => {
            const items = this.items({ kind: 'code', node: list.items, env });
            return items?.map((item) => list.bind(item, env)) ?? [env];
        });
    }
    /** Values of a loop, once for every entry of its list. */
    each(node: ts.ForOfStatement, env: Env): readonly Env[] {
        const loop = this.#repeated(node.statement, node);
        const items = loop && this.items({ kind: 'code', node: loop.items, env });
        return items?.map((item) => loop?.bind(item, env) ?? env) ?? [env];
    }
    #repeated(node: ts.Node, parent: ts.Node): Loop | undefined {
        if (ts.isForOfStatement(parent) && parent.statement === node) {
            const { initializer, expression: items } = parent;
            const list = ts.isVariableDeclarationList(initializer) ? initializer.declarations : [];
            const bind = (item: Value, env: Env) => {
                const inner = new Env(env);
                for (const { name } of list) this.#assign(name, item, inner);
                return inner;
            };
            return { items, bind };
        }
        const callee =
            isFunction(node) && ts.isCallExpression(parent) ? bare(parent.expression) : undefined;
        const repeats =
            callee !== undefined &&
            ts.isPropertyAccessExpression(callee) &&
            ['forEach', 'map', 'flatMap'].includes(callee.name.text);
        if (!repeats || !isFunction(node)) return undefined;
        const bind = (item: Value, env: Env) => this.bind({ kind: 'function', node, env }, [item]);
        return { items: callee.expression, bind };
    }
    /** Entries of a list that is written in the code. Undefined for lists of records. */
    items(value: Value): readonly Value[] | undefined {
        const list = this.resolve(value);
        if (list.kind === 'bag') return list.items.has('0') ? [...list.items.values()] : undefined;
        if (list.kind !== 'code') return undefined;
        const { node, env } = list;
        if (ts.isArrayLiteralExpression(node))
            return node.elements.flatMap((item): readonly Value[] =>
                ts.isSpreadElement(item)
                    ? (this.items({ kind: 'code', node: item.expression, env }) ?? [])
                    : [{ kind: 'code', node: item, env }]
            );
        // `new Map([['/plans', plans]])`
        const [first] = ts.isNewExpression(node) ? (node.arguments ?? []) : [];
        if (first && ts.isArrayLiteralExpression(bare(first)))
            return this.items({ kind: 'code', node: first, env });
        return ts.isCallExpression(node) ? this.#listed(node, env) : undefined;
    }
    /** `Object.entries(labels)` and lists that were only sorted or cut. */
    #listed(call: ts.CallExpression, env: Env): readonly Value[] | undefined {
        const callee = bare(call.expression);
        if (!ts.isPropertyAccessExpression(callee)) return undefined;
        const name = callee.name.text;
        const [first] = call.arguments;
        const from = bare(callee.expression);
        if (ts.isIdentifier(from) && from.text === 'Object' && first)
            return this.#properties(this.of(first, env), name);
        return sameList.has(name) ? this.items({ kind: 'code', node: from, env }) : undefined;
    }
    #properties(value: Value, name: string): readonly Value[] | undefined {
        if (value.kind !== 'code' || !ts.isObjectLiteralExpression(value.node)) return undefined;
        const entries = [...this.entries(value)];
        if (name === 'keys') return entries.map(([key]) => text(key));
        if (name === 'values') return entries.map(([, found]) => found);
        return name === 'entries'
            ? entries.map(([key, found]) => listOf([text(key), found]))
            : undefined;
    }
    /** Properties of a record that is written in the code. Empty for everything else. */
    entries(value: Value): ReadonlyMap<string, Value> {
        const found = this.resolve(value);
        if (found.kind === 'bag') return found.items;
        const entries = new Map<string, Value>();
        if (found.kind !== 'code' || !ts.isObjectLiteralExpression(found.node)) return entries;
        const { node, env } = found;
        for (const item of node.properties) {
            const key = keyOf(item.name);
            const spread = ts.isSpreadAssignment(item)
                ? this.entries({ kind: 'code', node: item.expression, env })
                : [];
            for (const [name, inner] of spread) entries.set(name, inner);
            const inner = key === undefined ? undefined : this.#member(found, key);
            if (key !== undefined && inner) entries.set(key, inner);
        }
        return entries;
    }
}
