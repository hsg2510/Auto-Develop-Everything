import type {
    FactOf,
    Need,
    ReportView,
    SourceCandidate,
    SourceCatalog,
    SourceFact,
    SourceLink,
} from '@ade/contracts';
import { fits, pageOf, type Router } from './address.js';
import type { ControlFact } from './sighting.js';

// The rest is either found out by experiments or says nothing about who may use it.
const conditional = new Set<Need['kind']>(['role', 'permission', 'session', 'flag', 'unknown']);
function distinct(needs: readonly Need[]): readonly Need[] {
    const known = new Map(needs.map((need) => [JSON.stringify(need), need]));
    return [...known.values()];
}

/** Judges what only the code knows. Nothing here is a reason to open a page. */
export class Candidates {
    readonly #visited: ReadonlySet<string>;
    readonly #routes: ReadonlyMap<string, FactOf<'route'>>;
    readonly #linked: ReadonlySet<string>;
    constructor(
        private readonly catalog: SourceCatalog,
        view: ReportView,
        links: readonly SourceLink[],
        router: Router
    ) {
        const pages = new Set(view.states.map(({ template }) => pageOf(template)));
        this.#visited = new Set([...pages].flatMap((page) => router.route(page)?.path ?? page));
        const routes = catalog.facts.filter((fact) => fact.kind === 'route');
        this.#routes = new Map(routes.map((route) => [route.path, route]));
        this.#linked = new Set(links.map(({ factId }) => factId));
    }
    all(): readonly SourceCandidate[] {
        return this.catalog.facts.flatMap((fact) => this.#judge(fact) ?? []);
    }
    #judge(fact: SourceFact): SourceCandidate | undefined {
        switch (fact.kind) {
            case 'route': {
                return this.#visited.has(fact.path) ? undefined : this.#route(fact);
            }
            case 'control': {
                return this.#linked.has(fact.id) ? undefined : this.#control(fact);
            }
            case 'endpoint': {
                return this.#endpoint(fact);
            }
            case 'entity':
            case 'test': {
                return undefined;
            }
        }
    }
    #route({ id: factId, needs, linked }: FactOf<'route'>): SourceCandidate {
        const guarded = needs.some(({ kind }) => conditional.has(kind));
        const reason = linked ? (guarded ? 'needs' : 'unvisited') : 'hidden';
        return { factId, reason, needs };
    }
    #control({ id: factId, shown, pages }: ControlFact): SourceCandidate {
        const routes = pages.flatMap((page) => this.#routes.get(page) ?? []);
        const visited = pages.length === 0 || pages.some((page) => this.#visited.has(page));
        // Whoever sees one of the pages has met the needs of that page.
        const guards = visited ? [] : (routes[0]?.needs ?? []);
        const needs = distinct([...guards, ...shown]);
        const hidden = !visited && routes.length > 0 && routes.every(({ linked }) => !linked);
        if (hidden) return { factId, reason: 'hidden', needs };
        if (needs.some(({ kind }) => visited || conditional.has(kind)))
            return { factId, reason: 'needs', needs };
        return { factId, reason: visited ? 'unseen' : 'unvisited', needs };
    }
    /** An endpoint is a candidate of its own only when no control leads to it. */
    #endpoint({
        id: factId,
        method,
        path,
        needs,
    }: FactOf<'endpoint'>): SourceCandidate | undefined {
        const called = this.catalog.facts.some(
            (fact) =>
                fact.kind === 'control' &&
                fact.calls.some((call) => call.method === method && fits(path, call.path))
        );
        return called ? undefined : { factId, reason: 'hidden', needs };
    }
}
