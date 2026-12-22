import type { ConditionRule, Need, SourceLink, SourcePremise, UIState } from '@ade/contracts';
import { stableId } from '@ade/scenarios';
import { isMet, settingsOf } from './setting.js';
import type { ControlFact, Sighting } from './sighting.js';
import type { Pairing } from './link.js';
import { describeNeed, describeNeeds, matches } from './wording.js';

/** Why an experiment or a screen speaks against what the code asks for. */
export interface Objection {
    readonly premise: SourcePremise;
    readonly fact: ControlFact;
    readonly source: string;
    readonly observed: string;
    readonly states: readonly UIState[];
}
interface Verdict {
    readonly status: SourcePremise['status'];
    readonly conditionId: string | null;
    readonly observed?: string;
    readonly states?: readonly UIState[];
}
type Factor = ConditionRule['factors'][number];

function ready({ observation }: UIState, id: string): boolean {
    return observation.actions.some((a) => a.id === id && !a.disabled && !a.ambiguous);
}
function covers({ name, value, kind }: Factor, need: Need): boolean {
    // A box that has to be ticked is named by its own label.
    if (kind === 'checked') return matches(need.value ?? need.name, name);
    if (!matches(need.name, name)) return false;
    // Any option would do as long as no other one was tried in vain.
    return value === null ? need.value === null : need.value === null || matches(need.value, value);
}
function describeFactors({ factors }: ConditionRule): string {
    return factors
        .map(({ name, value }) => (value === null ? name : name + ': ' + value))
        .join(' + ');
}

/** The untouched control was already usable, although the code asks for a setting. */
function contradiction(
    { action, states }: Sighting,
    needs: readonly Need[]
): { readonly need: Need; readonly state: UIState } | undefined {
    for (const state of states) {
        if (!state.observation.stable || !ready(state, action.id)) continue;
        const need = needs.find((item) => isMet(state, item) === false);
        if (need) return { need, state };
    }
    return undefined;
}
/** What an experiment has proven about the control, compared with all that the code asks for. */
function compare(
    fact: ControlFact,
    needs: readonly Need[],
    states: readonly UIState[],
    own: readonly ConditionRule[]
): Verdict {
    // A setting that the page starts with is never varied, so no experiment names it.
    const varied = needs.filter((need) => states.some((state) => isMet(state, need) === false));
    const equal = own.find(
        ({ factors }) =>
            varied.every((need) => factors.some((factor) => covers(factor, need))) &&
            factors.every((factor) => needs.some((need) => covers(factor, need)))
    );
    if (equal) return { status: 'Supported', conditionId: equal.id };
    // Something that the analysis did not understand may be the reason for another result.
    const vague = [...fact.shown, ...fact.enabled].some(({ kind }) => kind === 'unknown');
    const [other] = own;
    if (!other || vague) return { status: 'Proposed', conditionId: null };
    const ids = new Set(other.trials.flatMap(({ stateIds }) => stateIds));
    return {
        status: 'Refuted',
        conditionId: other.id,
        observed: '필요한 설정: ' + describeFactors(other),
        states: states.filter(({ id }) => ids.has(id)),
    };
}
function judge(
    fact: ControlFact,
    needs: readonly Need[],
    uses: readonly Sighting[],
    rules: readonly ConditionRule[]
): Verdict {
    const actions = new Set(uses.map(({ action }) => action.id));
    const own = rules.filter(
        ({ actionId, status }) => actions.has(actionId) && status === 'Supported'
    );
    for (const use of uses) {
        const found = contradiction(use, needs);
        if (!found) continue;
        const observed = '‘' + describeNeed(found.need) + '’ 없이도 사용할 수 있음';
        const conditionId = own[0]?.id ?? null;
        return { status: 'Refuted', conditionId, observed, states: [found.state] };
    }
    return compare(
        fact,
        needs,
        uses.flatMap((use) => use.states),
        own
    );
}

export interface Premises {
    readonly premises: readonly SourcePremise[];
    readonly objections: readonly Objection[];
}
/** Compares the settings that the code asks for with the experiments of the run. */
export function premisesOf(
    facts: readonly ControlFact[],
    pairings: readonly Pairing[],
    links: readonly SourceLink[],
    rules: readonly ConditionRule[]
): Premises {
    const objections: Objection[] = [];
    const premises = facts.flatMap((fact): SourcePremise[] => {
        const needs = settingsOf([...fact.shown, ...fact.enabled]);
        if (needs.length === 0) return [];
        const uses = pairings
            .filter(({ facts: found }) => found.length === 1 && found[0] === fact)
            .map(({ sighting }) => sighting);
        const link = links.find(({ factId, status }) => factId === fact.id && status === 'Linked');
        const { status, conditionId, observed, states = [] } = judge(fact, needs, uses, rules);
        const premise = {
            id: stableId('premise', [fact.id]),
            factId: fact.id,
            featureId: link?.featureId ?? null,
            name: fact.name ?? '',
            needs,
            status,
            conditionId,
        };
        if (observed !== undefined)
            objections.push({ premise, fact, observed, states, source: describeNeeds(needs) });
        return [premise];
    });
    return { premises, objections };
}
