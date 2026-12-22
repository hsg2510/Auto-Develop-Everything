import type { ActionSpec, ConditionRule, Factor, Transition, Trial, UIState } from '@ade/contracts';
import { recordOf } from './controls.js';
import {
    covers,
    replaced,
    same,
    screensOf,
    slotOf,
    without,
    type Combination,
    type Reading,
    type Screen,
    type Setting,
} from './settings.js';
import { stableId } from './snapshot.js';

const MAX_WAYS = 3;
const MAX_ALTERNATIVES = 3;
/** Least that is known to make a control available. */
export interface Goal {
    readonly screen: Screen;
    readonly target: ActionSpec;
    readonly needs: Combination;
}
/** One combination to look at, compared with all the needs. */
export interface Check {
    readonly settings: Combination;
    readonly without: Setting | null;
    readonly instead: Setting | null;
}

export function isReady(state: UIState, { id }: ActionSpec): boolean {
    return ready(state, id);
}
function ready({ observation }: UIState, id: string): boolean {
    return observation.actions.some((a) => a.id === id && !a.disabled && !a.ambiguous);
}
function own({ settings }: Reading, target: ActionSpec): Combination {
    return without(settings, slotOf(target));
}
// A control in a record depends on that record. Shapes and entries of a feed come and go.
function plain(action: ActionSpec): boolean {
    const usable = action.kind === 'click' || action.kind === 'fill' || action.kind === 'select';
    if (!usable || action.sensitive || action.ambiguous || action.visual) return false;
    return recordOf(action.context) === undefined;
}
/** Controls of a screen that are missing or locked as long as nothing was set. */
export function waiting({ base, readings }: Screen): readonly ActionSpec[] {
    const found = new Map<string, ActionSpec>();
    for (const { state } of [{ state: base }, ...readings])
        for (const action of state.observation.actions) {
            const slot = slotOf(action);
            if (plain(action) && !found.has(slot) && !ready(base, action.id))
                found.set(slot, action);
        }
    return [...found.values()];
}
/** Combinations with which the control was available, ignoring what it was set to itself. */
export function successes(screen: Screen, target: ActionSpec): readonly Combination[] {
    return screen.readings
        .filter(({ state }) => ready(state, target.id))
        .map((item) => own(item, target));
}
/** Settings that nobody has seen to be necessary. The others were missing when it did not work. */
export function doubtful({ screen, target, needs }: Goal): readonly Setting[] {
    const failures = screen.readings.filter(({ state }) => !ready(state, target.id));
    return [...needs.values()].filter(({ slot }) => {
        const rest = without(needs, slot);
        return !failures.some((item) => covers(rest, own(item, target)));
    });
}
export function goalsOf(screen: Screen): readonly Goal[] {
    return waiting(screen).flatMap((target) => {
        const sets = successes(screen, target).toSorted((a, b) => a.size - b.size);
        const least: Combination[] = [];
        for (const set of sets) if (!least.some((known) => covers(known, set))) least.push(set);
        // Something else than a setting made it available.
        if (least.some((set) => set.size === 0)) return [];
        return least.slice(0, MAX_WAYS).map((needs) => ({ screen, target, needs }));
    });
}

export function checksOf({ screen, needs }: Goal): readonly Check[] {
    const settings = [...needs.values()];
    const omitted = settings.map((item) => ({
        settings: without(needs, item.slot),
        without: item,
        instead: null,
    }));
    const swapped = settings.flatMap((item) =>
        (item.kind === 'selected' ? (screen.slots.get(item.slot) ?? []) : [])
            .filter(({ action }) => action.id !== item.action.id)
            .slice(0, MAX_ALTERNATIVES)
            .map((other) => ({ settings: replaced(needs, other), without: item, instead: other }))
    );
    return [{ settings: needs, without: null, instead: null }, ...omitted, ...swapped];
}
export interface Result {
    readonly states: readonly UIState[];
    // Undefined when nobody has seen the combination, or when it did not decide the outcome.
    readonly available: boolean | undefined;
}
export function resultOf({ screen, target }: Goal, settings: Combination): Result {
    const states = screen.readings
        .filter((item) => same(own(item, target), settings))
        .map(({ state }) => state);
    const outcomes = new Set(states.map((state) => ready(state, target.id)));
    return { states, available: outcomes.size === 1 ? outcomes.has(true) : undefined };
}
/** Attempts that led to one of the states, or started there when it is the untouched screen. */
export function arrivals(
    states: readonly UIState[],
    settings: Combination,
    transitions: readonly Transition[]
): readonly Transition[] {
    const ids = new Set(states.map(({ id }) => id));
    const into = transitions.filter(({ from, to }) => ids.has(to) && !ids.has(from));
    if (settings.size > 0) return into;
    return [...into, ...transitions.filter(({ from, to }) => ids.has(from) && !ids.has(to))];
}

function trial(goal: Goal, check: Check, transitions: readonly Transition[]): Trial[] {
    const { states, available } = resultOf(goal, check.settings);
    if (available === undefined) return [];
    const ways = arrivals(states, check.settings, transitions);
    const evidence = [...states, ...ways].flatMap(({ evidenceIds }) => evidenceIds);
    return [
        {
            without: check.without?.action.id ?? null,
            ...(check.instead ? { instead: check.instead.action.option ?? '' } : {}),
            available,
            stateIds: states.map(({ id }) => id),
            attemptIds: [...new Set(ways.map(({ attemptId }) => attemptId))],
            evidenceIds: [...new Set(evidence)],
        },
    ];
}
/** Names the setting that the trials left out. The option matters once another was not enough. */
function factorOf(goal: Goal, checks: readonly Check[], setting: Setting): Factor {
    const { action, kind } = setting;
    const others = checks.filter((c) => c.instead !== null && c.without === setting);
    const any =
        others.length > 0 && others.every((c) => resultOf(goal, c.settings).available === true);
    const value = kind === 'selected' && !any ? (action.option ?? null) : null;
    return { actionId: action.id, name: action.name, kind, value };
}
/** Without a need, the control has to be out of reach. Another option may do as well. */
function consistent(item: Trial): boolean {
    return item.instead !== undefined || !item.available;
}
function ruleOf(goal: Goal, transitions: readonly Transition[], role: string): ConditionRule {
    const { screen, target, needs } = goal;
    const checks = checksOf(goal);
    const trials = checks.flatMap((check) => trial(goal, check, transitions));
    const [whole, ...parts] = trials;
    const supported =
        trials.length === checks.length &&
        whole?.available === true &&
        parts.every((item) => consistent(item));
    const settings = [...needs.values()];
    const factors = settings.map((setting) => factorOf(goal, checks, setting));
    const shown = screen.base.observation.actions.some(({ id }) => id === target.id);
    // Whichever option was tried, the same need is the same rule.
    const key = settings.map(({ slot }, index) => [slot, factors[index]?.value]);
    return {
        id: stableId('condition', [role, screen.template, target.id, key]),
        actionId: target.id,
        featureId: null,
        name: target.name,
        template: screen.template,
        role,
        otherwise: shown ? 'disabled' : 'absent',
        factors,
        status: supported ? 'Supported' : 'Proposed',
        reproduced: supported && trials.every(({ attemptIds }) => attemptIds.length >= 2),
        trials,
    };
}
/** Whether nothing is left to find out about it. */
export function isProven(goal: Goal, transitions: readonly Transition[]): boolean {
    return ruleOf(goal, transitions, '').reproduced;
}
/** Derives what controls depend on from what was seen with and without each setting. */
export function conditions(
    states: readonly UIState[],
    transitions: readonly Transition[],
    scopeRole: string
): readonly ConditionRule[] {
    const rules = new Map<string, ConditionRule>();
    for (const screen of screensOf(states))
        for (const goal of goalsOf(screen)) {
            const rule = ruleOf(goal, transitions, screen.role ?? scopeRole);
            const known = rules.get(rule.id);
            if (known?.status !== 'Supported') rules.set(rule.id, rule);
        }
    return [...rules.values()];
}
