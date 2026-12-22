import type { SourceCatalog, SourceFact, SourceLink } from '@ade/contracts';
import { fits, pageOfUrl, type Router } from './address.js';
import { labelsOf, sameRole, type ControlFact, type Sighting } from './sighting.js';
import { matchName, matches } from './wording.js';

type Basis = SourceLink['basis'][number];
export interface Requests {
    /** Requests that the page sent after an action. */
    of(actionId: string): readonly { readonly method: string; readonly path: string }[];
}
/** One use of a control on one page, with the facts that fit it best. */
export interface Pairing {
    readonly sighting: Sighting;
    readonly facts: readonly ControlFact[];
    readonly basis: readonly Basis[];
}
interface Score {
    readonly fact: ControlFact;
    readonly basis: readonly Basis[];
    readonly rank: readonly number[];
}

function regionScore(fact: ControlFact, context: string): readonly [hits: number, rank: number] {
    const seen = labelsOf(context);
    const hits = fact.region.filter((label) => seen.some((item) => matches(label, item))).length;
    const absent = fact.region.length - hits;
    return [hits, hits * 2 - absent - (seen.length - hits)];
}
function sends(fact: ControlFact, sent: ReturnType<Requests['of']>): boolean {
    return fact.calls.some((call) =>
        sent.some(({ method, path }) => method === call.method && fits(call.path, path))
    );
}
/** Page, name and role have to agree. Everything else only tells equal controls apart. */
function score(
    { action, page }: Sighting,
    fact: ControlFact,
    router: Router,
    requests: Requests
): Score | undefined {
    const name = matchName(fact.name, action.name);
    const known = fact.pages.length > 0;
    if (name === 'none' || !sameRole(fact, action)) return undefined;
    if (known && !router.covers(fact.pages, page)) return undefined;
    const [hits, region] = regionScore(fact, action.context);
    const target = action.href === undefined ? undefined : pageOfUrl(action.href);
    const leads = fact.opens !== null && target !== undefined && router.same(fact.opens, target);
    const request = sends(fact, requests.of(action.id));
    const basis: Basis[] = ['name', 'role'];
    if (known) basis.unshift('page');
    if (hits > 0) basis.push('region');
    if (leads) basis.push('target');
    if (request) basis.push('request');
    const flags = [name === 'exact', known, leads, request].map(Number);
    const [exact = 0, placed = 0, ...rest] = flags;
    return { fact, basis, rank: [exact, placed, region, ...rest] };
}
function compare(one: readonly number[], other: readonly number[]): number {
    const index = one.findIndex((value, at) => value !== other[at]);
    return index === -1 ? 0 : (one[index] ?? 0) - (other[index] ?? 0);
}

export function pair(
    sightings: readonly Sighting[],
    facts: readonly ControlFact[],
    router: Router,
    requests: Requests
): readonly Pairing[] {
    return sightings.flatMap((sighting): Pairing[] => {
        const scores = facts
            .flatMap((fact) => score(sighting, fact, router, requests) ?? [])
            .toSorted((a, b) => compare(b.rank, a.rank));
        const [best] = scores;
        if (!best) return [];
        const equal = scores.filter(({ rank }) => compare(rank, best.rank) === 0);
        return [{ sighting, facts: equal.map(({ fact }) => fact), basis: best.basis }];
    });
}

/** Keeps one link for each feature and fact. A clear match on any page decides. */
class Links {
    readonly #links = new Map<string, SourceLink>();
    add(link: SourceLink): void {
        const key = JSON.stringify([link.featureId, link.factId]);
        const known = this.#links.get(key);
        if (!known || (known.status === 'Ambiguous' && link.status === 'Linked')) {
            this.#links.set(key, link);
            return;
        }
        if (known.status !== link.status) return;
        const basis = [...new Set([...known.basis, ...link.basis])];
        this.#links.set(key, { ...known, basis });
    }
    all(): readonly SourceLink[] {
        return [...this.#links.values()];
    }
}

type Reference = Readonly<{ fact: SourceFact; basis: Basis }>;
/** What the code of a control leads to: its route, its endpoints, their tables and its tests. */
class References {
    readonly #known = new Map<string, readonly Reference[]>();
    constructor(
        private readonly catalog: SourceCatalog,
        private readonly router: Router
    ) {}
    of(fact: ControlFact): readonly Reference[] {
        const known = this.#known.get(fact.id);
        if (known) return known;
        const found = this.catalog.facts.flatMap((other): Reference[] => this.#relate(fact, other));
        const all = [...found, ...this.#entities(found)];
        this.#known.set(fact.id, all);
        return all;
    }
    #relate(fact: ControlFact, other: SourceFact): Reference[] {
        switch (other.kind) {
            case 'route': {
                const { opens } = fact;
                const leads = opens !== null && this.router.route(opens) === other;
                return leads ? [{ fact: other, basis: 'target' }] : [];
            }
            case 'endpoint': {
                const called = fact.calls.some(
                    ({ method, path }) => method === other.method && fits(other.path, path)
                );
                return called ? [{ fact: other, basis: 'reference' }] : [];
            }
            case 'test': {
                const { pages, names } = other;
                const here = pages.length === 0 || pages.some((page) => this.#shows(fact, page));
                const used = names.some((name) => matches(fact.name, name));
                return here && used ? [{ fact: other, basis: 'reference' }] : [];
            }
            case 'control':
            case 'entity': {
                return [];
            }
        }
    }
    #shows({ pages }: ControlFact, page: string): boolean {
        return pages.length === 0 || this.router.covers(pages, page);
    }
    #entities(found: readonly Reference[]): readonly Reference[] {
        const names = new Set(
            found.flatMap(({ fact }) =>
                fact.kind === 'endpoint' ? fact.effects.map(({ entity }) => entity) : []
            )
        );
        return this.catalog.facts.flatMap((fact): Reference[] =>
            fact.kind === 'entity' && names.has(fact.name) ? [{ fact, basis: 'reference' }] : []
        );
    }
}

export function linksOf(
    pairings: readonly Pairing[],
    catalog: SourceCatalog,
    router: Router
): readonly SourceLink[] {
    const links = new Links();
    const references = new References(catalog, router);
    for (const { sighting, facts, basis } of pairings) {
        const { featureId } = sighting;
        const status = facts.length === 1 ? 'Linked' : 'Ambiguous';
        for (const fact of facts) {
            links.add({ featureId, factId: fact.id, status, basis, via: null });
            for (const { fact: other, basis: reason } of references.of(fact))
                links.add({
                    featureId,
                    factId: other.id,
                    status,
                    basis: [reason],
                    via: fact.id,
                });
        }
    }
    return links.all();
}
