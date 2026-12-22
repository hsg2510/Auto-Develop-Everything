import { createHash } from 'node:crypto';
import type ts from 'typescript';
import type { FactOf, Need, Place, SourceFact } from '@ade/contracts';
import type { Conditions } from './conditions.js';
import type { Label, Sketch } from './controls.js';
import { symbolAt } from './elements.js';
import type { Code } from './program.js';
import type { Context, Leaf } from './context.js';
import { Renderer } from './render.js';
import type { Resolver } from './resolver.js';
import { safeText } from './secrets.js';
import { Settings, unique, type Named } from './settings.js';
import { HOLE, plain, type Wording } from './wording.js';

const access = new Set<Need['kind']>(['role', 'permission', 'session', 'flag']);
export function placeOf(code: Code, node: ts.Node): Place {
    const file = code.nameOf(node.getSourceFile());
    return { file, line: code.lineOf(node), symbol: symbolAt(node) };
}
export function factId(parts: readonly unknown[]): string {
    return 'src_' + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20);
}
type ControlFact = FactOf<'control'>;
type RouteFact = FactOf<'route'>;
interface Drawn {
    readonly sketch: Sketch;
    readonly names: readonly Wording[];
    readonly origin: ts.Node;
}
const blank: Omit<Context, 'env' | 'scope'> = {
    shown: [],
    enabled: [],
    region: [],
    label: undefined,
    fold: undefined,
    form: undefined,
    stack: [],
    base: undefined,
    leaf: undefined,
    outlet: undefined,
    choices: undefined,
};
export { blank as emptyContext };

function find(ids: readonly string[], from: ReadonlyMap<string, Label>): Label | undefined {
    return ids.map((id) => from.get(id)).find((label) => label !== undefined);
}
function wordingOf({ text }: Wording): string {
    const name = safeText(plain(text));
    return name === '' || name === HOLE ? '' : name;
}
/** Everything that one start of the user interface can show. */
export class PageSet {
    readonly renderer: Renderer;
    constructor(
        private readonly code: Code,
        resolver: Resolver,
        conditions: Conditions
    ) {
        this.renderer = new Renderer(resolver, conditions);
    }
    facts(): readonly SourceFact[] {
        const drawn = this.renderer.sketches.map((sketch) => this.#name(sketch));
        const settings = new Settings(drawn.flatMap((item) => named(item)));
        const routes = this.#routes(settings);
        const guards = new Map(routes.map(({ path, needs }) => [path, needs]));
        const all = routes.map(({ path }) => path);
        const controls = drawn.flatMap((item) => this.#controls(item, settings, guards, all));
        return [...this.#linked(routes, controls), ...merged(controls)];
    }
    /** The name that a browser would give the control. */
    #name(sketch: Sketch): Drawn {
        const { labels, texts } = this.renderer.drawer;
        const label =
            find(sketch.naming, texts) ??
            sketch.own ??
            find(sketch.labels, labels) ??
            sketch.wrapped ??
            sketch.last;
        return { sketch, names: label?.names ?? [], origin: label?.origin ?? sketch.node };
    }
    #routes(settings: Settings): readonly RouteFact[] {
        const found = new Map<string, Leaf>();
        for (const leaf of this.renderer.leaves)
            if (!found.has(leaf.path)) found.set(leaf.path, leaf);
        return [...found.values()].map(({ path, node, needs, guards }) => {
            const asked = settings.needs(guards.terms ?? []).filter(({ kind }) => access.has(kind));
            const place = placeOf(this.code, node);
            const id = factId(['route', place.file, path]);
            // A table that names a role and the guard that checks it say the same.
            const known = new Set(asked.map(({ kind }) => kind));
            const all = unique([...asked, ...needs.filter(({ kind }) => !known.has(kind))]);
            return { id, kind: 'route', place, path, needs: all, linked: false };
        });
    }
    #linked(routes: readonly RouteFact[], controls: readonly ControlFact[]): readonly RouteFact[] {
        const targets = controls.flatMap(({ opens }) => opens ?? []);
        const led = new Set(
            [...targets, ...this.renderer.redirects].map((target) => routeOf(target, routes)?.path)
        );
        return routes.map((route) => ({ ...route, linked: led.has(route.path) }));
    }
    #controls(
        { sketch, names, origin }: Drawn,
        settings: Settings,
        guards: ReadonlyMap<string, readonly Need[]>,
        all: readonly string[]
    ): readonly ControlFact[] {
        const pages = sketch.scope.paths.filter((path) => all.includes(path));
        // Whoever sees the page has already met what the page itself asks for.
        const known = pages.map((path) => new Set((guards.get(path) ?? []).map((n) => keyOf(n))));
        const guarded = (need: Need) =>
            known.length > 0 && known.every((needs) => needs.has(keyOf(need)));
        const base = this.#base(sketch, settings);
        const place = placeOf(this.code, origin);
        const wordings = names.length > 0 ? names : [{ text: '', when: [] }];
        return wordings.map((wording): ControlFact => {
            const shown = settings.needs([...sketch.shown, ...wording.when]);
            const name = wordingOf(wording) || null;
            const open = shown.filter((need) => !guarded(need));
            return { ...base, id: '', place, pages, name, shown: open };
        });
    }
    #base({ role, region, enabled, opens, trace, rules }: Sketch, settings: Settings) {
        const calls = trace.calls.map(({ method, path }) => ({ method, path: safeText(path) }));
        return {
            kind: 'control',
            role,
            region: region.map((label) => safeText(label)).filter((label) => label !== ''),
            enabled: settings.needs(enabled),
            opens: opens === null ? null : safeText(opens),
            calls: distinct(calls),
            rules: rules.map((rule) => safeText(rule)),
        } as const;
    }
}
function named({ sketch, names }: Drawn): readonly Named[] {
    const { role, choices, value, trace } = sketch;
    return names.slice(0, 1).map((wording) => ({
        role,
        value,
        name: wordingOf(wording) || HOLE,
        changes: trace.changes,
        choices: new Map(choices.map((choice) => [choice.value, safeText(choice.label)])),
    }));
}
function keyOf(need: Need): string {
    return JSON.stringify(need);
}
function distinct<T>(items: readonly T[]): readonly T[] {
    return [...new Map(items.map((item) => [JSON.stringify(item), item])).values()];
}
/** The same place with the same meaning on several pages is one control. */
function merged(facts: readonly ControlFact[]): readonly ControlFact[] {
    const found = new Map<string, ControlFact>();
    for (const fact of facts) {
        const { pages, place, ...rest } = fact;
        const key = factId([rest, place.file, place.line]);
        const known = found.get(key);
        const all = [...new Set([...(known?.pages ?? []), ...pages])];
        found.set(key, { ...fact, id: key, pages: all });
    }
    return [...found.values()];
}

function segments(path: string): readonly string[] {
    return path.split('/').filter((part) => part !== '');
}
/** The route that answers an address. A literal one wins over a parameter. */
function routeOf(target: string, routes: readonly RouteFact[]): RouteFact | undefined {
    const wanted = segments(target.replace(/^#/u, ''));
    const fitting = routes.filter(({ path }) => {
        const parts = segments(path);
        return (
            parts.length === wanted.length &&
            parts.every((part, index) => part.startsWith(':') || part === wanted[index])
        );
    });
    const open = ({ path }: RouteFact) =>
        segments(path).filter((part) => part.startsWith(':')).length;
    return fitting.toSorted((a, b) => open(a) - open(b))[0];
}
