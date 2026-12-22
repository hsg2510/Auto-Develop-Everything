import type { LiveFinding, UIState } from '@ade/contracts';

/** Regions that change by themselves, once per kind of page and role. */
export function liveRegions(states: readonly UIState[], scopeRole: string): readonly LiveFinding[] {
    const found = new Map<string, LiveFinding & { readonly stateIds: string[] }>();
    for (const { id, template, role = scopeRole, observation } of states)
        for (const region of observation.live ?? []) {
            const key = JSON.stringify([template, role, region.name, region.change]);
            const known = found.get(key);
            if (known) known.stateIds.push(id);
            else found.set(key, { ...region, template, role, stateIds: [id] });
        }
    return [...found.values()];
}
