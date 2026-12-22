import type { Insight, ReportView } from '@ade/contracts';
import { conditions } from '@ade/scenarios';
import { designs } from './design.js';
import { entities } from './entity.js';
import { liveRegions } from './live.js';
import { routes } from './route.js';
import { visuals } from './visual.js';

/**
 * What the records of a run add up to. Nothing here is stored, so it also applies to runs that
 * are older than these questions.
 */
export function deriveInsight(view: ReportView): Insight {
    const { states, transitions, features, scope } = view;
    const owners = new Map(features.flatMap((f) => f.actionIds.map((id) => [id, f.id] as const)));
    return {
        visuals: visuals(view, owners),
        live: liveRegions(states, scope.role),
        conditions: conditions(states, transitions, scope.role).map((rule) => ({
            ...rule,
            featureId: owners.get(rule.actionId) ?? null,
        })),
        entities: entities(view),
        designs: designs(states),
        routes: routes(view),
    };
}
