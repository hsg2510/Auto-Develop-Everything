import ts from 'typescript';
import type { FactOf, Need } from '@ade/contracts';
import type { Conditions } from './conditions.js';
import { HandlerReader, type Offer } from './handlers.js';
import { factId, placeOf } from './pages.js';
import { Dispatch, isVerb, pathOfRegex } from './dispatch.js';
import { descendants, type Code } from './program.js';
import type { Resolver } from './resolver.js';
import { below, chancesOf, Routers, type Chance } from './routers.js';
import { needsOf } from './routes.js';
import { safeText } from './secrets.js';
import { Settings } from './settings.js';
import { bare, literalOf, namesIn, nowhere, type Value } from './values.js';
import { Wordings } from './wording.js';

type Endpoint = FactOf<'endpoint'>;
const both = /^([A-Z]+) (\/\S*)$/u;
function written(node: ts.Expression): Value {
    return { kind: 'code', node, env: nowhere };
}

/** The text in front of the first unknown part, and that part: `'/api' + path` */
function joined(node: ts.Expression): readonly [head: string, rest: ts.Expression] | undefined {
    if (ts.isTemplateExpression(node)) {
        const [first] = node.templateSpans;
        return first && [node.head.text, first.expression];
    }
    if (!ts.isBinaryExpression(node) || !ts.isStringLiteralLike(node.left)) return undefined;
    const adds = node.operatorToken.kind === ts.SyntaxKind.PlusToken;
    return adds ? [node.left.text, node.right] : undefined;
}

/** Finds the addresses that a server answers, in the common ways to write them. */
export class ServerReader {
    readonly #resolver: Resolver;
    readonly #wordings: Wordings;
    readonly #routers: Routers;
    readonly #calls: readonly ts.CallExpression[];
    constructor(
        private readonly code: Code,
        private readonly conditions: Conditions,
        resolver: Resolver
    ) {
        this.#resolver = resolver;
        this.#wordings = new Wordings(resolver, conditions, () => []);
        this.#routers = new Routers(code, resolver, this.#wordings);
        this.#calls = code.all(code.files, (node) => ts.isCallExpression(node));
    }
    read(entities: readonly string[]): readonly Endpoint[] {
        this.#routers.read(this.#calls);
        const dispatch = new Dispatch(this.#resolver, this.#wordings);
        const offers = [
            ...this.#calls.flatMap((call) => this.#called(call)),
            ...this.#records(),
            ...this.code.files.flatMap((file) => this.#file(file)),
            ...dispatch.offers(this.code.files),
        ];
        const handlers = new HandlerReader(this.#resolver, this.conditions, entities);
        const found = new Map<string, Endpoint>();
        for (const offer of offers) {
            const path = safeText(below('', offer.path));
            const key = offer.method + ' ' + path;
            if (!found.has(key)) found.set(key, this.#endpoint(offer, path, handlers));
        }
        return [...found.values()];
    }
    #endpoint(
        { method, node, parts, needs }: Offer,
        path: string,
        handlers: HandlerReader
    ): Endpoint {
        const place = placeOf(this.code, node);
        const duties = handlers.read(parts, method);
        const checked = new Set(duties.needs.map(({ kind }) => kind));
        return {
            ...duties,
            id: factId(['endpoint', place.file, method, path]),
            kind: 'endpoint',
            place,
            method,
            path,
            needs: [...duties.needs, ...needs.filter(({ kind }) => !checked.has(kind))],
        };
    }

    #called(call: ts.CallExpression): readonly Offer[] {
        const callee = bare(call.expression);
        const verb = ts.isPropertyAccessExpression(callee) && isVerb(callee.name.text);
        const offer = verb
            ? this.#routed(call, callee.expression, callee.name.text)
            : this.#listed(call);
        return offer?.parts.some((part) => !('statements' in part) && this.#handles(part)) === true
            ? [offer]
            : [];
    }
    /** `router.get('/plans', requireUser, listPlans)` */
    #routed(call: ts.CallExpression, router: ts.Expression, verb: string): Offer | undefined {
        const chained = this.#chained(router);
        const path = chained?.path ?? this.#routers.address(call.arguments[0]);
        if (path === undefined) return undefined;
        const trace = this.#routers.trace(chained?.router ?? router);
        const { prefix, guards, when } = trace
            ? this.#routers.place(trace, call)
            : { prefix: '', guards: [], when: [] };
        const scoped = trace ? this.#routers.scoped(trace, path, call) : [];
        const own = call.arguments.slice(chained ? 0 : 1).map((node) => written(node));
        const whole = below(prefix, path);
        const method = verb.toUpperCase();
        const parts = [...guards, ...scoped, ...own];
        const needs = this.#existing([...when, ...chancesOf(call, nowhere)]);
        return { method, path: whole, node: call, parts, needs };
    }
    /** Flags and rights without which the server does not know the address. */
    #existing(chances: readonly Chance[]): readonly Need[] {
        return chances
            .flatMap(({ value, holds }) =>
                new Settings([]).needs(this.conditions.of(value, holds) ?? [])
            )
            .filter(({ kind }) => ['flag', 'role', 'permission', 'session'].includes(kind));
    }
    /** `route('GET', '/api/plans', listPlans)` */
    #listed(call: ts.CallExpression): Offer | undefined {
        const [first, second] = call.arguments;
        const name = first && literalOf(this.#resolver.of(first, nowhere));
        if (name === undefined) return undefined;
        const [, joined, address] = both.exec(name) ?? [];
        const method = joined ?? name;
        // Some projects leave the first slash to the function that they call.
        const own = address ?? this.#pattern(second) ?? this.#relative(second);
        if (own === undefined || !isVerb(method)) return undefined;
        const path = below(this.#before(call, address === undefined ? 1 : 0), own);
        const parts = call.arguments
            .slice(address === undefined ? 2 : 1)
            .map((node) => written(node));
        const needs = parts.flatMap((part) =>
            needsOf(this.#resolver.entries(part), this.#resolver, this.conditions)
        );
        return { method: method.toUpperCase(), path, node: call, parts, needs };
    }
    /** What the called function puts before an address: `new RegExp('^/v1/' + path)` */
    #before(call: ts.CallExpression, index: number): string {
        const run = this.#resolver.function(call, nowhere)?.called.node;
        const name = run?.parameters[index]?.name;
        if (!run?.body || !name || !ts.isIdentifier(name)) return '';
        const heads = descendants(run.body, ts.isExpression).flatMap((node) => {
            const [head, rest] = joined(node) ?? [];
            if (head === undefined || !rest || namesIn(rest)[0] !== name.text) return [];
            return /^\^?((?:\\?\/[\w.-]+)+)\\?\/?$/u.exec(head)?.[1] ?? [];
        });
        return heads[0]?.replaceAll('\\', '') ?? '';
    }
    /** `router.route('/plans').get(list).post(create)` */
    #chained(
        node: ts.Expression
    ): { readonly path: string; readonly router: ts.Expression } | undefined {
        const inner = bare(node);
        const callee = ts.isCallExpression(inner) ? bare(inner.expression) : undefined;
        if (!ts.isCallExpression(inner) || !callee || !ts.isPropertyAccessExpression(callee))
            return undefined;
        const path =
            callee.name.text === 'route' ? this.#routers.address(inner.arguments[0]) : undefined;
        return path === undefined
            ? this.#chained(callee.expression)
            : { path, router: callee.expression };
    }
    #handles(value: Value): boolean {
        const found = this.#resolver.resolve(value);
        if (found.kind === 'function') return true;
        const wrapped = found.kind === 'code' && ts.isCallExpression(found.node);
        return (
            wrapped &&
            found.node.arguments.some(
                (node) => this.#resolver.of(node, found.env).kind === 'function'
            )
        );
    }
    #pattern(node: ts.Expression | undefined): string | undefined {
        const found = node && this.#resolver.of(node, nowhere);
        if (found?.kind === 'code' && ts.isRegularExpressionLiteral(found.node))
            return pathOfRegex(found.node.text);
        return this.#routers.address(node);
    }

    #relative(node: ts.Expression | undefined): string | undefined {
        const text = node && literalOf(this.#resolver.of(node, nowhere));
        return text !== undefined && /^\w[\w:/.-]*$/u.test(text) ? '/' + text : undefined;
    }

    /** `{ method: 'GET', path: '/api/plans', handler }` and `{ 'GET /api/plans': handler }` */
    #records(): readonly Offer[] {
        const records = this.code.all(this.code.files, (node) =>
            ts.isObjectLiteralExpression(node)
        );
        return records.flatMap((node): readonly Offer[] => {
            const value: Value = { kind: 'code', node, env: nowhere };
            const items = this.#resolver.entries(value);
            const keyed = [...items].flatMap(([key, part]): Offer[] => {
                const [, method, path] = both.exec(key) ?? [];
                const known = method !== undefined && path !== undefined && this.#handles(part);
                return known
                    ? [
                          {
                              method,
                              path,
                              node: part.kind === 'code' ? part.node : node,
                              parts: [part],
                              needs: [],
                          },
                      ]
                    : [];
            });
            const single = this.#record(node, items);
            return single ? [...keyed, single] : keyed;
        });
    }
    #record(node: ts.Node, items: ReadonlyMap<string, Value>): Offer | undefined {
        const method = items.get('method');
        const verb = method && literalOf(this.#resolver.resolve(method));
        const address = items.get('path') ?? items.get('url') ?? items.get('pattern');
        const path = address?.kind === 'code' ? this.#pattern(address.node) : undefined;
        if (verb === undefined || path === undefined || !isVerb(verb)) return undefined;
        const parts = [...items.values()].filter(
            (part) => this.#handles(part) || this.#resolver.items(part) !== undefined
        );
        if (!parts.some((part) => this.#handles(part))) return undefined;
        const needs = needsOf(items, this.#resolver, this.conditions);
        return { method: verb.toUpperCase(), path, node, parts, needs };
    }
    /** `app/api/plans/route.ts` with `export function GET` and `pages/api/plans.ts` */
    #file(file: ts.SourceFile): readonly Offer[] {
        const name = this.code.nameOf(file);
        const route = /(?:^|\/)app\/(.*?)\/?route\.[cm]?[jt]s$/u.exec(name)?.[1];
        const old = /(?:^|\/)pages\/(api\/.*?)(?:\/index)?\.[jt]s$/u.exec(name)?.[1];
        const folder = route ?? old;
        if (folder === undefined) return [];
        const parts = folder.split('/').filter((part) => !/^\(.*\)$/u.test(part));
        const path =
            '/' + parts.map((part) => part.replace(/^\[(?:\.{3})?(.+)\]$/u, ':$1')).join('/');
        const module = this.code.checker.getSymbolAtLocation(file);
        const exported = module ? this.code.checker.getExportsOfModule(module) : [];
        return exported.flatMap((symbol): Offer[] => {
            const value = this.#resolver.declared(symbol, nowhere);
            const known = route === undefined ? symbol.name === 'default' : isVerb(symbol.name);
            if (!known || !value) return [];
            const node = symbol.declarations?.[0] ?? file;
            const method = route === undefined ? 'GET' : symbol.name;
            return [{ method, path, node, parts: [value], needs: [] }];
        });
    }
}
