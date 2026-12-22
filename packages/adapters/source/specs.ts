import ts from 'typescript';
import type { FactOf } from '@ade/contracts';
import type { Conditions } from './conditions.js';
import { factId, placeOf } from './pages.js';
import type { Code } from './program.js';
import type { Resolver } from './resolver.js';
import { safeText } from './secrets.js';
import { addressOf } from './trace.js';
import {
    bare,
    calleeName,
    isFunction,
    literalOf,
    nowhere,
    type Env,
    type Value,
} from './values.js';
import { HOLE, plain, Wordings } from './wording.js';

type Test = FactOf<'test'>;
interface Found {
    readonly pages: Set<string>;
    readonly names: Set<string>;
}
const cases = /^(?:x?(?:it|test)|fit)$/u;
const groups = /^(?:x?describe|fdescribe|suite|context)$/u;
const visits = new Set(['goto', 'visit', 'navigate', 'pushState']);
const byText =
    /^(?:get|find|query)(?:All)?By(?:Role|Label|LabelText|Text|Placeholder|PlaceholderText|Title|AltText)$/u;

/** `test.describe.skip('…')` as its single names. */
function wordsOf(node: ts.Expression): readonly string[] {
    const inner = bare(node);
    if (ts.isIdentifier(inner)) return [inner.text];
    if (ts.isPropertyAccessExpression(inner))
        return [...wordsOf(inner.expression), inner.name.text];
    return ts.isCallExpression(inner) ? wordsOf(inner.expression) : [];
}
function isCase(call: ts.CallExpression): boolean {
    const words = wordsOf(call.expression);
    return (
        cases.test(words[0] ?? '') &&
        !words.some((word) => groups.test(word) || /^(?:before|after|use|step|extend)/u.test(word))
    );
}
function isGroup(call: ts.CallExpression): boolean {
    return wordsOf(call.expression).some((word) => groups.test(word));
}
function skipped(call: ts.CallExpression): boolean {
    const words = wordsOf(call.expression);
    return words.some((word) => /^(?:skip|todo|fixme|xit|xtest|xdescribe)$/u.test(word));
}

/** Reads what the tests of a project say about it. None of them is run. */
export class TestReader {
    readonly #wordings: Wordings;
    constructor(
        private readonly code: Code,
        private readonly resolver: Resolver,
        conditions: Conditions
    ) {
        this.#wordings = new Wordings(resolver, conditions, () => []);
    }
    read(): readonly Test[] {
        const calls = this.code.all(this.code.tests, (node) => ts.isCallExpression(node));
        return calls.flatMap((call) => {
            const [title] = call.arguments;
            const text = title && isCase(call) ? this.#text(title, nowhere) : undefined;
            return text === undefined ? [] : [this.#test(call, text)];
        });
    }
    #text(node: ts.Expression, env: Env): string | undefined {
        const inner = bare(node);
        if (ts.isRegularExpressionLiteral(inner)) {
            // Only plain words say what somebody would read on the page.
            const source = inner.text.replace(/^\/\^?/u, '').replace(/\$?\/[a-z]*$/u, '');
            return /^[\p{L}\p{N}\s]+$/u.test(source) ? source : undefined;
        }
        const text = this.#wordings.single({ kind: 'code', node: inner, env });
        return text === undefined || plain(text) === '' || plain(text) === HOLE
            ? undefined
            : plain(text);
    }
    #test(call: ts.CallExpression, title: string): Test {
        const found: Found = { pages: new Set(), names: new Set() };
        const outer = groupsAround(call);
        for (const group of [call.getSourceFile(), ...outer]) this.#prepare(group, found);
        for (const argument of call.arguments.slice(1)) this.#follow(argument, nowhere, found, 0);
        const place = placeOf(this.code, call);
        const inner = call.arguments.slice(1).some((node) => isFunction(node) && skips(node));
        const off =
            inner || [call, ...outer].some((item) => ts.isCallExpression(item) && skipped(item));
        return {
            id: factId(['test', place.file, place.line, title]),
            kind: 'test',
            place: { ...place, symbol: null },
            title: safeText(title),
            status: off ? 'skipped' : 'active',
            pages: [...found.pages],
            names: [...found.names],
        };
    }
    /** `beforeEach(async ({ page }) => page.goto('/plans'))` */
    #prepare(group: ts.Node, found: Found): void {
        const body = ts.isCallExpression(group)
            ? group.arguments.find((node) => isFunction(node))
            : group;
        const block = body && isFunction(body) ? body.body : body;
        if (!block) return;
        ts.forEachChild(block, (statement) => {
            const call = ts.isExpressionStatement(statement) ? statement.expression : undefined;
            if (!call || !ts.isCallExpression(call) || !calleeName(call).startsWith('before'))
                return;
            for (const argument of call.arguments) this.#follow(argument, nowhere, found, 0);
        });
    }
    #follow(node: ts.Node, env: Env, found: Found, depth: number): void {
        if (ts.isCallExpression(node)) this.#call(node, env, found, depth);
        ts.forEachChild(node, (child) => {
            this.#follow(child, env, found, depth);
        });
    }
    #call(call: ts.CallExpression, env: Env, found: Found, depth: number): void {
        const name = calleeName(call);
        const [first, second] = call.arguments;
        const run = depth < 4 ? this.resolver.function(call, env) : undefined;
        if (run?.called.node.body) {
            const inner = this.resolver.bind(run.called, run.values);
            this.#follow(run.called.node.body, inner, found, depth + 1);
            return;
        }
        if (visits.has(name) && first) {
            const text = this.#text(first, env)?.replace(/^(?:https?:\/\/[^/]+|\{\})(?=\/)/u, '');
            const page = text === undefined ? undefined : addressOf(text);
            if (page !== undefined) found.pages.add(safeText(page));
        }
        const label = byText.test(name)
            ? name.endsWith('Role')
                ? this.#name(second, env)
                : first
            : undefined;
        const text = label && this.#text(label, env);
        if (text !== undefined) found.names.add(safeText(text));
    }
    /** `{ name: '저장' }` */
    #name(options: ts.Expression | undefined, env: Env): ts.Expression | undefined {
        const value: Value | undefined =
            options && this.resolver.entries({ kind: 'code', node: options, env }).get('name');
        const found = value && this.resolver.resolve(value);
        const known =
            found?.kind === 'code' &&
            (literalOf(found) !== undefined || ts.isRegularExpressionLiteral(found.node));
        return known ? found.node : undefined;
    }
}
function groupsAround(node: ts.Node): readonly ts.CallExpression[] {
    const { parent } = node;
    if (ts.isSourceFile(node) || ts.isSourceFile(parent)) return [];
    const own = ts.isCallExpression(parent) && isGroup(parent) ? [parent] : [];
    return [...groupsAround(parent), ...own];
}
/** `test.skip()` inside of a test, without a condition. */
function skips(node: ts.Node): boolean {
    let found = false;
    ts.forEachChild(node, (child) => {
        const plainCall = ts.isExpressionStatement(child) && ts.isCallExpression(child.expression);
        if (plainCall)
            found ||= skipped(child.expression) && child.expression.arguments.length === 0;
        if (ts.isBlock(child)) found ||= skips(child);
    });
    return found;
}
