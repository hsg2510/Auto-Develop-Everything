import type { ActionSpec, Need, UIState } from '@ade/contracts';
import { realOption } from '@ade/scenarios';
import { matches } from './wording.js';

const ticks = new Set(['checkbox', 'switch', 'radio', 'menuitemcheckbox', 'menuitemradio']);

/** Controls of a screen with which the setting is made. Each option of a list is one of them. */
function controlsFor({ observation }: UIState, need: Need): readonly ActionSpec[] {
    return observation.actions.filter((action) => {
        const { kind, role, name, option } = action;
        if (kind === 'select')
            return matches(need.name, name) && fitsOption(need.value, option ?? '');
        if (kind === 'fill') return matches(need.name, name);
        // The value of a group of radio buttons is the label of one of them.
        return kind === 'click' && ticks.has(role) && matches(need.value ?? need.name, name);
    });
}
function fitsOption(value: string | null, option: string): boolean {
    return value === null || matches(value, option);
}
function isMade(action: ActionSpec): boolean {
    if (action.kind === 'fill') return action.filled === true && action.invalid !== true;
    if (action.kind === 'select') return action.selected === true && realOption(action);
    return action.checked === true;
}
/** Whether a screen meets the need. Undefined when it does not show the setting. */
export function isMet(state: UIState, need: Need): boolean | undefined {
    const controls = controlsFor(state, need);
    if (controls.length === 0) return undefined;
    return controls.some((action) => isMade(action)) !== need.negated;
}
/** The control that makes a setting. Undefined when the screen offers none. */
export function controlFor(state: UIState, need: Need): ActionSpec | undefined {
    return controlsFor(state, need).find((action) => {
        // Only a box can be set back by using it once more.
        if (action.disabled || (need.negated && action.kind !== 'click')) return false;
        return action.kind !== 'select' || realOption(action);
    });
}
export function settingsOf(needs: readonly Need[]): readonly Need[] {
    return needs.filter(({ kind }) => kind === 'setting');
}
