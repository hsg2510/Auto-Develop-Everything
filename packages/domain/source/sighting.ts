import type { ActionSpec, FactOf, ReportView, UIState } from '@ade/contracts';
import { pageOf } from './address.js';

export type ControlFact = FactOf<'control'>;
/** One control of a feature on one page, with every state that showed it. */
export interface Sighting {
    readonly featureId: string;
    readonly action: ActionSpec;
    readonly page: string;
    readonly states: readonly UIState[];
}

const roles: Readonly<Record<string, ControlFact['role']>> = {
    button: 'button',
    link: 'link',
    textbox: 'textbox',
    searchbox: 'textbox',
    spinbutton: 'textbox',
    checkbox: 'checkbox',
    switch: 'checkbox',
    menuitemcheckbox: 'checkbox',
    radio: 'radio',
    menuitemradio: 'radio',
    combobox: 'combobox',
    listbox: 'combobox',
    tab: 'tab',
};
export function sameRole(fact: ControlFact, { role }: ActionSpec): boolean {
    return fact.role === (roles[role] ?? 'other');
}
export function labelsOf(context: string): readonly string[] {
    return context
        .split(' / ')
        .map((part) => part.replace(/^\S+\s*/u, ''))
        .filter((label) => label !== '');
}

export function sightings({ features, states }: ReportView): readonly Sighting[] {
    const owners = new Map<string, string[]>();
    for (const { id, actionIds } of features)
        for (const actionId of actionIds)
            owners.set(actionId, [...(owners.get(actionId) ?? []), id]);
    const shown = new Map(features.map(({ id, stateIds }) => [id, new Set(stateIds)]));
    const found = new Map<string, Sighting & { readonly states: UIState[] }>();
    for (const state of states)
        for (const action of state.observation.actions)
            for (const featureId of owners.get(action.id) ?? []) {
                // Equal controls of different pages are different features with the same action.
                if (shown.get(featureId)?.has(state.id) === false) continue;
                const page = pageOf(state.template);
                const key = JSON.stringify([featureId, action.id, page]);
                const known = found.get(key);
                if (known) known.states.push(state);
                else found.set(key, { featureId, action, page, states: [state] });
            }
    return [...found.values()];
}
