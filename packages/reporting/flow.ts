import type { ActionSpec, ReportView, Transition, UIState } from '@ade/contracts';
import { findDoors, nameScreens, type Doors } from './names.js';

/** What using a control led to, as far as this run knows. */
export type Outcome = 'move' | 'change' | 'same' | 'out' | 'held' | 'idle';
/** One control of a screen with everything it offers, such as all options of a list. */
export interface FlowItem {
    readonly featureId: string | null;
    readonly actionId: string;
    // The state whose capture shows the control.
    readonly stateId: string;
    readonly kind: ActionSpec['kind'];
    readonly outcome: Outcome;
    // False when a link address or another screen is the only source of the outcome.
    readonly tried: boolean;
    // Screen and state behind the control.
    readonly to: string | null;
    readonly result: string | null;
    // Host of an outside link, or the code of the reason why the control was not used.
    readonly note: string | null;
    // Part of the menu that most screens share.
    readonly common: boolean;
    // Appears only after another control of the screen was used.
    readonly later: boolean;
}
export interface FlowMove {
    readonly to: string;
    readonly result: string;
    readonly causes: readonly { readonly actionId: string; readonly stateId: string }[];
    // The way on which the map first arrives at the screen.
    readonly first: boolean;
}
export interface FlowScreen {
    // Also the ID of the state that stands for the screen.
    readonly id: string;
    readonly stateIds: readonly string[];
    readonly name: string;
    readonly detail: string;
    readonly template: string;
    readonly dialog: boolean;
    // Named after the link that opens it, since its title does not tell it from the start page.
    readonly entry: boolean;
    readonly depth: number;
    readonly parent: string | null;
    readonly items: readonly FlowItem[];
    readonly moves: readonly FlowMove[];
}

interface Group {
    readonly main: UIState;
    readonly states: readonly UIState[];
    // Everything that can be used on the screen, in any of its states.
    readonly actions: ReadonlySet<string>;
}
interface Use {
    readonly state: UIState;
    readonly action: ActionSpec;
}
function controlOf({ id, name, role, context, href, visual }: ActionSpec): string {
    // Drawn shapes have nothing but their place, so each stands for itself.
    return JSON.stringify([name, role, context, href ?? null, visual === undefined ? null : id]);
}
function keyOf({ id, template, role, observation }: UIState, doors: Doors): string {
    const { dialogs, title } = observation;
    return JSON.stringify([role, template, dialogs.at(-1) ?? null, title, doors.get(id) ?? null]);
}
/** Whether both states show one page that has two addresses, such as / and /index. */
function samePage(a: UIState, b: UIState): boolean {
    const [one, two] = [a.observation, b.observation];
    if (a.role !== b.role || one.title !== two.title || one.headings.length === 0) return false;
    if (one.dialogs.length + two.dialogs.length > 0) return false;
    if (JSON.stringify(one.headings) !== JSON.stringify(two.headings)) return false;
    const names = new Set(one.actions.map(({ name }) => name));
    const shared = two.actions.filter(({ name }) => names.has(name)).length;
    return shared >= 0.8 * Math.max(one.actions.length, two.actions.length);
}
/** States by the screen they belong to. */
function screens(states: readonly UIState[], doors: Doors): readonly (readonly UIState[])[] {
    const joined: UIState[][] = [];
    for (const [state, ...others] of Map.groupBy(states, (item) => keyOf(item, doors)).values()) {
        if (!state) continue;
        const twin = joined.find(([first]) => first !== undefined && samePage(first, state));
        if (twin) twin.push(state, ...others);
        else joined.push([state, ...others]);
    }
    return joined;
}
/** States that a person would call the same screen. The simplest way there leads to the main one. */
function groups(view: ReportView, doors: Doors): readonly Group[] {
    return screens(view.states, doors).flatMap((states) => {
        const [first] = states.toSorted(
            (a, b) =>
                Number(b.picture !== undefined) - Number(a.picture !== undefined) ||
                a.path.length - b.path.length
        );
        const actions = new Set(
            states.flatMap(({ observation }) => observation.actions.map(({ id }) => id))
        );
        return first ? [{ main: first, states, actions }] : [];
    });
}

const strength: Readonly<Partial<Record<Outcome, number>>> = { move: 3, change: 2, same: 1 };
interface Result {
    readonly outcome: Outcome;
    readonly transition: Transition;
}
class FlowBuilder {
    readonly #doors: Doors;
    readonly #groups: readonly Group[];
    readonly #home = new Map<string, Group>();
    readonly #tries: ReadonlyMap<string, readonly Transition[]>;
    readonly #reasons = new Map<string, string>();
    readonly #features = new Map<string, string>();
    constructor(private readonly view: ReportView) {
        this.#doors = findDoors(view.states);
        this.#groups = groups(view, this.#doors);
        for (const group of this.#groups)
            for (const state of group.states) this.#home.set(state.id, group);
        for (const { id, actionIds } of view.features)
            for (const actionId of actionIds) this.#features.set(actionId, id);
        this.#tries = Map.groupBy(view.transitions, ({ actionId }) => actionId);
        for (const { from, actionId, reason } of view.attempts)
            if (reason !== null) this.#reasons.set(`${from ?? ''} ${actionId}`, reason);
        for (const { stateId, actionId, reason } of view.pending)
            this.#reasons.set(`${stateId} ${actionId}`, reason);
    }
    build(): readonly FlowScreen[] {
        const mains = this.#groups.map(({ main }) => main);
        const ids = mains.map(({ id }) => id);
        const names = nameScreens(mains, this.#doors);
        const moves = this.#groups.map((group) => this.#moves(group));
        const tree = arrange(ids, moves);
        const screens = this.#groups.map((group, index): FlowScreen => {
            const { main, states } = group;
            const { depth = 0, parent = null } = tree.get(main.id) ?? {};
            const arrivals = moves[index] ?? [];
            const reached = new Set<string>();
            return {
                id: main.id,
                stateIds: states.map(({ id }) => id),
                ...(names[index] ?? { name: main.template, detail: '' }),
                template: main.template,
                dialog: main.observation.dialogs.length > 0,
                entry: this.#doors.has(main.id),
                depth,
                parent,
                items: this.#items(group),
                moves: arrivals.map((move) => {
                    const first = tree.get(move.to)?.parent === main.id && !reached.has(move.to);
                    reached.add(move.to);
                    return { ...move, first };
                }),
            };
        });
        return ordered(screens);
    }
    #moves({ states }: Group): readonly Omit<FlowMove, 'first'>[] {
        const own = new Set(states.map(({ id }) => id));
        const steps = this.view.transitions.filter(
            ({ from, to }) => own.has(from) && !own.has(to) && this.#home.has(to)
        );
        const targets = Map.groupBy(steps, ({ to }) => this.#home.get(to)?.main.id ?? to);
        return [...targets].map(([to, found]) => {
            const causes = new Map(
                found.map(({ actionId, from }) => [actionId, { actionId, stateId: from }])
            );
            return { to, result: found[0]?.to ?? to, causes: [...causes.values()] };
        });
    }
    /** Controls in the order in which a person meets them on the screen. */
    #items(group: Group): readonly FlowItem[] {
        const { main, states } = group;
        const shown = [main, ...states.filter((state) => state !== main)].flatMap((state) =>
            state.observation.actions.map((action) => ({ state, action }))
        );
        const controls = Map.groupBy(shown, ({ action }) => controlOf(action));
        const items = [...controls.values()].flatMap((uses) => this.#item(uses, group));
        const height = new Map(main.picture?.spots.map(({ actionId, y }) => [actionId, y]));
        const place = ({ actionId }: FlowItem) => height.get(actionId) ?? Infinity;
        return items.toSorted((a, b) => {
            const [first, second] = [place(a), place(b)];
            return first === second ? 0 : first - second;
        });
    }
    #item(uses: readonly Use[], group: Group): readonly FlowItem[] {
        const [seen] = uses;
        if (!seen) return [];
        const ids = new Set(uses.map(({ action }) => action.id));
        const result = this.#result([...ids], group);
        const tried = result !== undefined && this.#home.get(result.transition.from) === group;
        const used = tried
            ? uses.find(({ action }) => action.id === result.transition.actionId)
            : undefined;
        const { state, action } = used ?? seen;
        const place = {
            featureId: this.#features.get(action.id) ?? null,
            actionId: action.id,
            stateId: state.id,
            kind: action.kind,
            common: this.#common(ids, group),
            later: seen.state !== group.main,
        };
        if (!result) return [{ ...place, tried: false, ...this.#untried(uses, group) }];
        const { outcome, transition } = result;
        const to = this.#home.get(transition.to)?.main.id ?? null;
        return [{ ...place, outcome, tried, to, result: transition.to, note: null }];
    }
    /** What happened when it was used here, or where the same control leads from elsewhere. */
    #result(ids: readonly string[], group: Group): Result | undefined {
        const all = ids
            .flatMap((id) => this.#tries.get(id) ?? [])
            .filter(({ from, to }) => this.#home.has(from) && this.#home.has(to))
            .map((transition) => ({ transition, outcome: this.#judge(transition) }))
            .toSorted((a, b) => (strength[b.outcome] ?? 0) - (strength[a.outcome] ?? 0));
        const here = all.find(({ transition }) => this.#home.get(transition.from) === group);
        return here ?? all.find(({ outcome }) => outcome === 'move');
    }
    #judge({ from, to }: Transition): Outcome {
        if (from === to) return 'same';
        return this.#home.get(from) === this.#home.get(to) ? 'change' : 'move';
    }
    #untried(
        uses: readonly Use[],
        group: Group
    ): Pick<FlowItem, 'outcome' | 'to' | 'result' | 'note'> {
        const nothing = { to: null, result: null };
        const href = uses.map(({ action }) => action.href).find((link) => link !== undefined);
        if (href !== undefined && URL.canParse(href)) {
            const { origin, host } = new URL(href);
            if (origin !== this.view.scope.origin)
                return { ...nothing, outcome: 'out', note: host };
            const targets = this.#groups.filter(({ main }) => main.observation.url === href);
            const [target] = targets;
            // Pages that differ in their query only have one address here. Any of them may follow.
            if (target && targets.length === 1 && target !== group)
                return { outcome: 'move', to: target.main.id, result: target.main.id, note: null };
        }
        const reasons = uses.map(({ state, action }) =>
            this.#reasons.get(`${state.id} ${action.id}`)
        );
        const note = reasons.find((reason) => reason !== undefined) ?? null;
        return { ...nothing, outcome: note === null ? 'idle' : 'held', note };
    }
    #common(ids: ReadonlySet<string>, { main }: Group): boolean {
        const pages = this.#groups.filter((group) => group.main.observation.dialogs.length === 0);
        const holders = pages.filter(({ actions }) => [...ids].some((id) => actions.has(id)));
        // Behind a dialog the page is still there, but it is not what the dialog is about.
        if (main.observation.dialogs.length > 0)
            return holders.some((group) => group.main.template === main.template);
        return pages.length >= 4 && holders.length * 2 > pages.length;
    }
}

interface Place {
    readonly depth: number;
    readonly parent: string | null;
}
/** Gives every screen one place in a tree, at the end of the shortest way that was found. */
function arrange(
    ids: readonly string[],
    moves: readonly (readonly Omit<FlowMove, 'first'>[])[]
): ReadonlyMap<string, Place> {
    const next = new Map(ids.map((id, index) => [id, moves[index] ?? []]));
    const places = new Map<string, Place>();
    for (const root of ids) {
        if (places.has(root)) continue;
        places.set(root, { depth: 0, parent: null });
        const queue = [root];
        for (const id of queue) {
            const depth = (places.get(id)?.depth ?? 0) + 1;
            for (const { to } of next.get(id) ?? []) {
                if (places.has(to)) continue;
                places.set(to, { depth, parent: id });
                queue.push(to);
            }
        }
    }
    return places;
}
/** Every screen directly after the one that leads to it, as in a table of contents. */
function ordered(screens: readonly FlowScreen[]): readonly FlowScreen[] {
    const children = Map.groupBy(screens, ({ parent }) => parent);
    const branch = (screen: FlowScreen): readonly FlowScreen[] => [
        screen,
        ...(children.get(screen.id) ?? []).flatMap((child) => branch(child)),
    ];
    return (children.get(null) ?? []).flatMap((root) => branch(root));
}

/** The screens of a run, the controls on them and the ways between them. */
export function projectFlow(view: ReportView): readonly FlowScreen[] {
    return new FlowBuilder(view).build();
}
