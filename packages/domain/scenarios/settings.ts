import type { ActionSpec, Factor, UIState } from '@ade/contracts';
import { isTick, realOption, recordOf, walled } from './controls.js';

/** One way to set a control: fill a field, choose an option, tick a box. */
export interface Setting {
    readonly action: ActionSpec;
    // Options of one select share it, because choosing one replaces the other.
    readonly slot: string;
    readonly kind: Factor['kind'];
}
export type Combination = ReadonlyMap<string, Setting>;
export interface Reading {
    readonly state: UIState;
    /** What differs from the untouched screen. */
    readonly settings: Combination;
}
/** All states of one screen that differ only in what was set. */
export interface Screen {
    readonly template: string;
    readonly role: string | undefined;
    readonly base: UIState;
    readonly readings: readonly Reading[];
    /** Every setting that was offered, in the order of the page. */
    readonly slots: ReadonlyMap<string, readonly Setting[]>;
}

function kindOf(action: ActionSpec): Factor['kind'] | undefined {
    if (action.kind === 'fill') return 'filled';
    if (action.kind === 'select') return 'selected';
    return isTick(action) ? 'checked' : undefined;
}
export function slotOf(action: ActionSpec): string {
    const { kind, context, role, name, id } = action;
    return kind === 'select' ? JSON.stringify([context, role, name]) : id;
}
function settingOf(action: ActionSpec): Setting | undefined {
    const kind = kindOf(action);
    const excluded = action.sensitive || action.ambiguous || recordOf(action.context) !== undefined;
    if (kind === undefined || excluded) return undefined;
    return { action, slot: slotOf(action), kind };
}
/** Whether the control only takes a value that stays on the screen. */
export function isSetting(action: ActionSpec): boolean {
    return kindOf(action) !== undefined;
}
function isSet({ filled, invalid, selected, checked, kind }: ActionSpec): boolean {
    if (kind === 'fill') return filled === true && invalid !== true;
    return kind === 'select' ? selected === true : checked === true;
}
function chosen(state: UIState): Combination {
    const set = state.observation.actions.filter((action) => isSet(action));
    return new Map(set.flatMap((action) => settingOf(action) ?? []).map((s) => [s.slot, s]));
}
/** Open tabs, areas and dialogs change what is on a screen without being a setting. */
function mode({ observation: { dialogs, actions } }: UIState): readonly unknown[] {
    const open = actions.filter(
        (a) => a.expanded === true || (a.role === 'tab' && a.selected === true)
    );
    return [dialogs, open.map(({ id }) => id).toSorted()];
}
function reading(state: UIState, defaults: Combination): Reading | undefined {
    const settings = new Map(chosen(state));
    for (const [slot, { action, kind }] of defaults) {
        const now = settings.get(slot);
        if (now?.action.id === action.id) settings.delete(slot);
        // A default that was taken back has no name of its own.
        else if (now === undefined && kind === 'checked' && action.role !== 'radio') return;
    }
    const { actions } = state.observation;
    return actions.some((action) => action.invalid === true) ? undefined : { state, settings };
}
function slotsOf(states: readonly UIState[], defaults: Combination): Screen['slots'] {
    const slots = new Map<string, Map<string, Setting>>();
    for (const { observation } of states)
        for (const action of observation.actions) {
            const setting = settingOf(action);
            if (!setting || defaults.get(setting.slot)?.action.id === action.id) continue;
            if (action.kind === 'select' && !realOption({ ...action, disabled: false })) continue;
            const known = slots.get(setting.slot) ?? new Map<string, Setting>();
            if (!known.has(action.id)) known.set(action.id, setting);
            slots.set(setting.slot, known);
        }
    return new Map([...slots].map(([slot, options]) => [slot, [...options.values()]]));
}

/** Groups states by screen. The one with the shortest way counts as untouched. */
export function screensOf(states: readonly UIState[]): readonly Screen[] {
    const groups = new Map<string, UIState[]>();
    for (const state of states) {
        if (!state.observation.stable || walled(state)) continue;
        const key = JSON.stringify([state.role, state.template, mode(state)]);
        groups.set(key, [...(groups.get(key) ?? []), state]);
    }
    return [...groups.values()].flatMap((group): Screen[] => {
        const ordered = group.toSorted((a, b) => a.path.length - b.path.length);
        const [base] = ordered;
        if (!base) return [];
        const defaults = chosen(base);
        const readings = ordered.flatMap((state) => reading(state, defaults) ?? []);
        const { template, role } = base;
        return [{ template, role, base, readings, slots: slotsOf(ordered, defaults) }];
    });
}
export function without(settings: Combination, slot: string): Combination {
    return new Map([...settings].filter(([key]) => key !== slot));
}
export function replaced(settings: Combination, setting: Setting): Combination {
    return new Map(settings).set(setting.slot, setting);
}
/** Whether everything in the first combination is part of the second one. */
export function covers(small: Combination, large: Combination): boolean {
    return [...small].every(([slot, { action }]) => large.get(slot)?.action.id === action.id);
}
export function same(one: Combination, other: Combination): boolean {
    return one.size === other.size && covers(one, other);
}
