import type { ActionSpec, Transition, UIState } from '@ade/contracts';
import { regions } from './controls.js';
import {
    arrivals,
    checksOf,
    doubtful,
    goalsOf,
    isProven,
    isReady,
    resultOf,
    successes,
    waiting,
    type Goal,
} from './condition.js';
import {
    covers,
    same,
    screensOf,
    slotOf,
    without,
    type Combination,
    type Screen,
    type Setting,
} from './settings.js';

const MAX_STEPS = 12;
const MAX_VARIANTS = 4;
/** A way to one combination from the untouched screen. */
export interface Trip {
    readonly start: UIState;
    readonly goal: string;
    readonly actions: readonly ActionSpec[];
    // Tells apart plans that repeat the same steps.
    readonly round: number;
}
export interface Laboratory {
    readonly states: readonly UIState[];
    readonly transitions: readonly Transition[];
    /** Whether an experiment may use the control as often as it likes. */
    readonly repeatable: (action: ActionSpec) => boolean;
    readonly known: (trip: Trip) => boolean;
}

function ordered({ slots }: Screen, settings: Combination): readonly ActionSpec[] {
    return [...slots.keys()].flatMap((slot) => settings.get(slot)?.action ?? []);
}
/** The next way that nobody has gone yet. Another order also shows that the order is irrelevant. */
function nextTrip(lab: Laboratory, screen: Screen, settings: Combination, goal: string): Trip[] {
    const actions = ordered(screen, settings);
    if (actions.length === 0 || actions.length > MAX_STEPS) return [];
    if (!actions.every((action) => lab.repeatable(action))) return [];
    const back = actions.toReversed();
    const orders = actions.length === 1 ? [actions, actions] : [actions, back, actions];
    const trip = orders
        .map((way, round) => ({ start: screen.base, goal, actions: way, round }))
        .find((item) => !lab.known(item));
    return trip ? [trip] : [];
}

/** Sets everything at once, with other options each time, to find out what can be unlocked. */
function sweeps(lab: Laboratory, screen: Screen): readonly Trip[] {
    const slots = [...screen.slots.values()].flatMap((options): Setting[][] => {
        const usable = options.filter(({ action }) => lab.repeatable(action));
        return usable.length === 0 ? [] : [usable];
    });
    if (slots.length < 2) return [];
    const most = Math.max(2, ...slots.map((options) => options.length));
    const goal = '함께 설정해야 열리는 조작이 있는지 확인';
    return parts(slots).flatMap((group) =>
        Array.from({ length: Math.min(most, MAX_VARIANTS) }).flatMap((_value, variant) => {
            const settings = group.flatMap((options) => options[variant % options.length] ?? []);
            const set = new Map(settings.map((setting) => [setting.slot, setting]));
            const actions = ordered(screen, set);
            const way = variant % 2 === 0 ? actions : actions.toReversed();
            const trip = { start: screen.base, goal, actions: way, round: 0 };
            // The order of the page can change as more of it is seen.
            const read = screen.readings.some((item) => same(item.settings, set));
            return read || lab.known(trip) ? [] : [trip];
        })
    );
}
/** Splits by region only when one plan would become too long. */
function parts(slots: readonly Setting[][]): readonly Setting[][][] {
    if (slots.length <= MAX_STEPS) return [[...slots]];
    const groups = new Map<string, Setting[][]>();
    for (const options of slots) {
        const key = regions(options[0]?.action.context ?? '')[0] ?? '';
        const size = groups.get(key)?.length ?? 0;
        const name = key + String(Math.floor(size / MAX_STEPS));
        groups.set(name, [...(groups.get(name) ?? []), options].slice(0, MAX_STEPS));
    }
    return [...groups.values()].filter((group) => group.length > 1);
}

/** Smaller combinations that probably suffice: shared by all successes, or close by. */
function guesses({ screen, target, needs }: Goal): readonly Combination[] {
    const all = successes(screen, target);
    const shared = [...needs].filter(([slot, setting]) =>
        all.every((set) => covers(new Map([[slot, setting]]), set))
    );
    const place = target.context;
    const near = [...needs].filter(([, { action }]) => action.context === place);
    return [new Map(shared), new Map(near)].filter((set) => set.size > 0 && set.size < needs.size);
}
/**
 * Sets the same in the opposite order. The first way showed which setting was the last one needed,
 * this one shows which was the first, so everything outside of the two is out of question.
 */
function turned({ screen, target, needs }: Goal, open: readonly Setting[]): readonly ActionSpec[] {
    const reached = screen.readings.find(
        ({ state, settings }) =>
            same(without(settings, slotOf(target)), needs) && isReady(state, target)
    );
    const path = reached?.state.path ?? [];
    const order = [...needs.values()].toSorted(
        (a, b) => path.indexOf(b.action.id) - path.indexOf(a.action.id)
    );
    const start = order.at(-1);
    return start && open.includes(start) ? order.map(({ action }) => action) : [];
}
/** Leaves out half of the open settings, then quarters, until each was left out on its own. */
function reductions(
    { needs }: Goal,
    open: readonly Setting[],
    unseen: (set: Combination) => boolean
): readonly Combination[] {
    for (let size = open.length > 3 ? Math.ceil(open.length / 2) : 1; ; ) {
        const smaller: Combination[] = [];
        for (let at = 0; at < open.length; at += size) {
            const left = new Set(open.slice(at, at + size).map(({ slot }) => slot));
            const rest = new Map([...needs].filter(([slot]) => !left.has(slot)));
            if (rest.size > 0 && unseen(rest)) smaller.push(rest);
        }
        if (smaller.length > 0 || size === 1) return smaller;
        size = Math.ceil(size / 2);
    }
}
/** Narrows down what a control needs as long as something about it may be unnecessary. */
function narrowing(lab: Laboratory, goal: Goal, title: string): readonly Trip[] {
    const { screen, needs } = goal;
    const unseen = (set: Combination) => resultOf(goal, set).states.length === 0;
    const go = (sets: readonly Combination[]) =>
        sets.flatMap((set) => nextTrip(lab, screen, set, title));
    const guess = guesses(goal).find((set) => unseen(set));
    const guessed = guess && !same(guess, needs) ? go([guess]) : [];
    if (guessed.length > 0) return guessed;
    const open = doubtful(goal);
    if (open.length > 1) {
        const actions = turned(goal, open);
        const trip = { start: screen.base, goal: title, actions, round: 0 };
        const usable = actions.length > 0 && actions.length <= MAX_STEPS;
        const allowed = usable && actions.every((action) => lab.repeatable(action));
        if (allowed && !lab.known(trip)) return [trip];
    }
    return go(reductions(goal, open, unseen));
}
function experiments(lab: Laboratory, goal: Goal): readonly Trip[] {
    const { screen, target } = goal;
    const title = '‘' + target.name + '’에 필요한 조건 확인';
    const narrower = narrowing(lab, goal, title);
    if (narrower.length > 0) return narrower;
    const go = (sets: readonly Combination[], text = title) =>
        sets.flatMap((set) => nextTrip(lab, screen, set, text));
    const checks = checksOf(goal).map(({ settings }) => settings);
    const open = go(checks.filter((set) => resultOf(goal, set).states.length === 0));
    if (open.length > 0) return open;
    const thin = checks.filter((set) => {
        const { states } = resultOf(goal, set);
        const ways = arrivals(states, set, lab.transitions);
        return new Set(ways.map(({ attemptId }) => attemptId)).size < 2;
    });
    return go(thin, title + ' · 재현');
}

/** Experiments on one screen about controls that no other screen has explained. */
function investigate(
    lab: Laboratory,
    screen: Screen,
    explained: ReadonlySet<string>
): readonly Trip[] {
    const open = waiting(screen).filter(({ id }) => !explained.has(id));
    const first = explained.size > 0 && open.length === 0 ? [] : sweeps(lab, screen);
    if (first.length > 0) return first;
    const goals = goalsOf(screen);
    return open.flatMap(({ id }) => {
        // Another way to the same control often turns out to be the first one with extras.
        const own = goals.filter(({ target }) => target.id === id);
        for (const goal of own) {
            const next = experiments(lab, goal);
            if (next.length > 0) return next;
        }
        return [];
    });
}
/** Next experiments about controls that wait for something. Empty once all is known. */
export function trips(lab: Laboratory): readonly Trip[] {
    const pages = new Map<string, Screen[]>();
    for (const screen of screensOf(lab.states)) {
        const key = JSON.stringify([screen.role, screen.template]);
        pages.set(key, [...(pages.get(key) ?? []), screen]);
    }
    return [...pages.values()].flatMap((screens) => {
        // An open area shows most controls of the page again, so one screen waits for the other.
        const explained = new Set<string>();
        for (const screen of screens) {
            const next = investigate(lab, screen, explained);
            if (next.length > 0) return next;
            for (const goal of goalsOf(screen))
                if (isProven(goal, lab.transitions)) explained.add(goal.target.id);
        }
        return [];
    });
}
