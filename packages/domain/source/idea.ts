import type { SourceCatalog, UIState } from '@ade/contracts';
import type { PlanProposal } from '@ade/scenarios';
import { Router, pageOf } from './address.js';
import { controlFor, isMet, settingsOf } from './setting.js';
import { describeNeeds } from './wording.js';

/**
 * Combinations of settings that the code asks for and that no screen has shown yet. They are only
 * proposals: the planner and the execution policy treat them like any other.
 */
export function ideasFrom(
    catalog: SourceCatalog,
    states: readonly UIState[]
): readonly PlanProposal[] {
    const router = new Router(catalog.facts.filter((fact) => fact.kind === 'route'));
    const screens = states
        .filter(({ observation }) => observation.stable)
        .toSorted((a, b) => a.path.length - b.path.length);
    return catalog.facts.flatMap((fact): PlanProposal[] => {
        if (fact.kind !== 'control') return [];
        const needs = settingsOf([...fact.shown, ...fact.enabled]);
        // Every single setting is tried by the exploration anyway.
        if (needs.filter(({ negated }) => !negated).length < 2) return [];
        const own = screens.filter(({ template }) => router.covers(fact.pages, pageOf(template)));
        const met = (state: UIState) => needs.every((need) => isMet(state, need) === true);
        if (own.some((state) => met(state))) return [];
        for (const state of own) {
            const open = needs.filter((need) => isMet(state, need) !== true);
            const actionIds = open.flatMap((need) => controlFor(state, need)?.id ?? []);
            if (actionIds.length < open.length) continue;
            const goal = '코드가 요구하는 조건 확인: ' + describeNeeds(needs);
            return [{ goal, actionIds, stateId: state.id }];
        }
        return [];
    });
}
