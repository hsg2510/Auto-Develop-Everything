import ts from 'typescript';
import { isVerb } from './dispatch.js';
import type { Code } from './program.js';
import type { Resolver } from './resolver.js';
import { bare, Env, isFunction, literalOf, nowhere, type Value } from './values.js';
import type { Wordings } from './wording.js';

/** The place where a router is made, which tells it apart from others. */
interface Trace {
    readonly router: string;
    // Added by `app.basePath('/api')`.
    readonly prefix: string;
}
interface Mount extends Partial<Trace> {
    readonly path: string;
    readonly node: ts.Node;
    readonly guards: readonly Value[];
    readonly when: readonly Chance[];
}
/** A condition of the server under which an address exists at all. */
export interface Chance {
    readonly value: Value;
    readonly holds: boolean;
}
export interface Position {
    readonly prefix: string;
    readonly guards: readonly Value[];
    readonly when: readonly Chance[];
}
const mounting = new Set(['use', 'route', 'register', 'mount', 'addHook']);
// Calls that give back the router itself, so that the next one can follow.
const passing = new Set([...mounting, 'all', 'on', 'basePath', 'prefix', 'routes', 'middleware']);

/** A router answers below the address where it is mounted. */
export function below(prefix: string, path: string): string {
    const whole = (prefix + '/' + path).replaceAll(/\/{2,}/gu, '/');
    return whole.replace(/(?<=.)\/$/u, '');
}
function idOf(node: ts.Node): string {
    return node.getSourceFile().fileName + ':' + String(node.pos) + ':' + String(node.end);
}
/** What stands before a router is asked first. What is added later does not count. */
function precedes(guard: ts.Node, node: ts.Node): boolean {
    return guard.getSourceFile() !== node.getSourceFile() || guard.pos < node.pos;
}
/** `if (flags.has('tags')) app.route('/tags', tags)` */
export function chancesOf(node: ts.Node, env: Env): readonly Chance[] {
    const { parent } = node;
    if (ts.isSourceFile(node) || ts.isSourceFile(parent) || isFunction(node)) return [];
    const outer = chancesOf(parent, env);
    const chance = (inner: ts.Expression, holds: boolean): readonly Chance[] => [
        ...outer,
        { value: { kind: 'code', node: inner, env }, holds },
    ];
    if (ts.isIfStatement(parent) && parent.expression !== node)
        return chance(parent.expression, parent.thenStatement === node);
    if (ts.isConditionalExpression(parent) && parent.condition !== node)
        return chance(parent.condition, parent.whenTrue === node);
    const second = ts.isBinaryExpression(parent) && parent.right === node ? parent : undefined;
    return second?.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? chance(second.left, true)
        : outer;
}
function memberOf(call: ts.CallExpression): ts.PropertyAccessExpression | undefined {
    const callee = bare(call.expression);
    return ts.isPropertyAccessExpression(callee) ? callee : undefined;
}

function madeBy(value: Value): ts.CallExpression | ts.NewExpression | undefined {
    const node = value.kind === 'code' ? bare(value.node) : undefined;
    return node && (ts.isCallExpression(node) || ts.isNewExpression(node)) ? node : undefined;
}

/** Finds the address and the guards that every router of a server has from outside. */
export class Routers {
    readonly #mounts = new Map<string, Mount[]>();
    readonly #guards = new Map<string, Mount[]>();
    readonly #own = new Map<string, string>();
    readonly #known = new Set<string>();
    constructor(
        private readonly code: Code,
        private readonly resolver: Resolver,
        private readonly wordings: Wordings
    ) {}
    read(calls: readonly ts.CallExpression[]): void {
        for (const call of calls) {
            const callee = memberOf(call);
            const name = callee?.name.text ?? '';
            // `context.get('user')` reads a value. An endpoint comes with its handler.
            const answers = isVerb(name) && call.arguments.length > 1;
            if (!callee || (!answers && !mounting.has(name))) continue;
            const trace = this.trace(callee.expression);
            if (trace) this.#known.add(trace.router);
        }
        for (const call of calls) {
            const callee = memberOf(call);
            const rounds = this.resolver.rounds(call);
            if (callee && mounting.has(callee.name.text))
                for (const env of rounds) this.#mount(call, callee.expression, env);
            else for (const env of rounds) this.#pass(call, env);
        }
    }

    /** Tells routers apart by the place where they are made. */
    trace(node: ts.Expression, env: Env = nowhere): Trace | undefined {
        let current: Value = { kind: 'code', node, env };
        let made: ts.Node | undefined;
        for (let step = 0; step < 40; step++) {
            const chained = this.#chained(current);
            if (chained) return chained;
            made = madeBy(current) ?? made;
            const next = this.resolver.step(current);
            if (next === current) break;
            current = next;
        }
        const parameter = this.#parameter(node, env);
        const place = current.kind === 'open' ? (parameter ?? made) : made;
        return place && { router: this.#remember(place), prefix: '' };
    }
    /** The path of a router that a call adds to. */
    address(node: ts.Expression | undefined, env: Env = nowhere): string | undefined {
        if (!node || isFunction(node)) return undefined;
        const text = this.wordings.single({ kind: 'code', node, env });
        return text !== undefined && /^[/*]/u.test(text) ? text : undefined;
    }
    /** Address and guards of a router, through every router that contains it. */
    place({ router, prefix }: Trace, node: ts.Node, depth = 0): Position {
        const guards = (this.#guards.get(router) ?? []).filter((guard) =>
            precedes(guard.node, node)
        );
        const inner = below(this.#own.get(router) ?? '', prefix);
        const own = guards.flatMap((guard) => (guard.path === '' ? guard.guards : []));
        const [mount] = this.#mounts.get(router) ?? [];
        if (!mount || depth > 8) return { prefix: inner, guards: own, when: [] };
        const parent = { router: mount.router ?? '', prefix: mount.prefix ?? '' };
        const above = this.place(parent, mount.node, depth + 1);
        const outside = this.#scoped(parent.router, mount.path, mount.node);
        return {
            prefix: below(below(above.prefix, mount.path), inner),
            guards: [...above.guards, ...outside, ...mount.guards, ...own],
            when: [...above.when, ...mount.when],
        };
    }
    /** `app.use('/admin/*', requireAdmin)` guards the addresses below it. */
    scoped({ router }: Trace, path: string, node: ts.Node): readonly Value[] {
        return this.#scoped(router, path, node);
    }
    #scoped(router: string, path: string, node: ts.Node): readonly Value[] {
        return (this.#guards.get(router) ?? []).flatMap((guard) => {
            const inside = guard.path !== '' && (path + '/').startsWith(guard.path + '/');
            return inside && precedes(guard.node, node) ? guard.guards : [];
        });
    }

    /** `new Hono().get('/plans', list).post('/plans', create)` */
    #chained(value: Value): Trace | undefined {
        const call = madeBy(value);
        if (value.kind !== 'code' || !call || !ts.isCallExpression(call)) return undefined;
        const { env } = value;
        const callee = memberOf(call);
        const name = callee?.name.text ?? '';
        const address = this.address(call.arguments[0], env);
        const passes = passing.has(name) || (isVerb(name) && address !== undefined);
        if (!callee || !passes) return undefined;
        const from = this.trace(callee.expression, env);
        const moved = name === 'basePath' || name === 'prefix';
        return from && moved ? { ...from, prefix: below(from.prefix, address ?? '') } : from;
    }
    /** `(app) => app.get('/plans', …)` adds to a router that it is given. */
    #parameter(node: ts.Expression, env: Env): ts.Node | undefined {
        const inner = bare(node);
        const symbol = ts.isIdentifier(inner) ? this.code.symbolOf(inner) : undefined;
        const declaration = symbol?.declarations?.[0];
        const free = symbol !== undefined && env.get(symbol) === undefined;
        return free && declaration && ts.isParameter(declaration) ? declaration : undefined;
    }
    /** `new Router({ prefix: '/plans' })` */
    #remember(node: ts.Node): string {
        const router = idOf(node);
        const made = ts.isCallExpression(node) || ts.isNewExpression(node);
        if (made && !this.#own.has(router))
            this.#own.set(router, this.#prefix(node.arguments ?? [], nowhere) ?? '');
        return router;
    }
    #prefix(nodes: readonly ts.Expression[], env: Env): string | undefined {
        for (const node of nodes) {
            const items = this.resolver.entries({ kind: 'code', node, env });
            const prefix = items.get('prefix') ?? items.get('basePath');
            if (prefix) return literalOf(this.resolver.resolve(prefix));
        }
        return undefined;
    }
    /** The router that is mounted, or the one that a plugin is given. */
    #target(node: ts.Expression, env: Env): Trace | undefined {
        const found = this.resolver.of(node, env);
        const [first] = found.kind === 'function' ? found.node.parameters : [];
        const given = first && { router: idOf(first), prefix: '' };
        const trace = given && this.#known.has(given.router) ? given : this.trace(node, env);
        return trace && this.#known.has(trace.router) ? trace : undefined;
    }
    /** `app.use('/api', requireUser, router)` */
    #mount(call: ts.CallExpression, owner: ts.Expression, env: Env): void {
        const parent = this.trace(owner, env);
        const path = this.address(call.arguments[0], env)?.replace(/\/?\*$/u, '');
        const rest = path === undefined ? call.arguments : call.arguments.slice(1);
        const targets = rest.map((node) => this.#target(node, env));
        const guards = rest
            .filter((_, index) => targets[index] === undefined)
            .map((node): Value => ({ kind: 'code', node, env }));
        const when = chancesOf(call, env);
        const mount = { ...parent, path: path ?? this.#prefix(rest, env) ?? '', guards, when };
        const routers = targets.flatMap((target) => target ?? []);
        for (const { router } of routers) this.#add(this.#mounts, router, { ...mount, node: call });
        // Without a router the guards stand before everything of their own router.
        if (routers.length === 0 && parent)
            this.#add(this.#guards, parent.router, { ...mount, path: path ?? '', node: call });
    }
    /** `addPlans(app)` */
    #pass(call: ts.CallExpression, env: Env): void {
        const run = this.resolver.function(call, env);
        for (const [index, parameter] of (run?.called.node.parameters ?? []).entries()) {
            const router = idOf(parameter);
            const given = call.arguments[index];
            const parent = given && this.#known.has(router) ? this.trace(given, env) : undefined;
            if (parent && parent.router !== router)
                this.#add(this.#mounts, router, {
                    ...parent,
                    path: '',
                    guards: [],
                    when: chancesOf(call, env),
                    node: call,
                });
        }
    }
    #add(to: Map<string, Mount[]>, router: string, mount: Mount): void {
        to.set(router, [...(to.get(router) ?? []), mount]);
    }
}
