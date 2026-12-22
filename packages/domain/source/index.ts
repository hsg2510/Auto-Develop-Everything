import type { FactOf, ReportView, SourceCatalog, SourceFact, SourceView } from '@ade/contracts';
import { Router } from './address.js';
import { Candidates } from './candidate.js';
import { Conflicts } from './conflict.js';
import { linksOf, pair, type Requests } from './link.js';
import { premisesOf } from './premise.js';
import { sightings, type Sighting } from './sighting.js';
export { ideasFrom } from './idea.js';

/** What was requested while the page showed the result of an action. */
function requestsOf({ states, transitions }: ReportView): Requests {
    const network = new Map(states.map(({ id, observation }) => [id, observation.network]));
    const sent = new Map<string, ReturnType<Requests['of']>[number][]>();
    for (const { actionId, to } of transitions)
        sent.set(actionId, [...(sent.get(actionId) ?? []), ...(network.get(to) ?? [])]);
    return { of: (actionId) => sent.get(actionId) ?? [] };
}
function ofKind<K extends SourceFact['kind']>(
    { facts }: SourceCatalog,
    kind: K
): readonly FactOf<K>[] {
    return facts.filter((fact): fact is FactOf<K> => fact.kind === kind);
}
/** Features on pages that the analysis knows, although it does not know them. */
function unmatched(
    seen: readonly Sighting[],
    linked: ReadonlySet<string>,
    router: Router
): readonly string[] {
    const open = seen.filter(
        ({ featureId, page }) => !linked.has(featureId) && router.route(page) !== undefined
    );
    return [...new Set(open.map(({ featureId }) => featureId))];
}

/**
 * Puts the code of a project next to what a browser has seen. The run stays as it is: a link, a
 * candidate or a conflict never changes a feature or its evidence.
 */
export function deriveSource(
    view: ReportView,
    catalog: SourceCatalog,
    evidenceId: string
): SourceView {
    const router = new Router(ofKind(catalog, 'route'));
    const controls = ofKind(catalog, 'control');
    const seen = sightings(view);
    const pairings = pair(seen, controls, router, requestsOf(view));
    const links = linksOf(pairings, catalog, router);
    const rules = view.insight?.conditions ?? [];
    const { premises, objections } = premisesOf(controls, pairings, links, rules);
    return {
        evidenceId,
        catalog,
        links,
        candidates: new Candidates(catalog, view, links, router).all(),
        conflicts: new Conflicts(view, catalog, router).all(seen, pairings, objections),
        premises,
        unmatched: unmatched(seen, new Set(links.map(({ featureId }) => featureId)), router),
    };
}
