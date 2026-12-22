import type { ActionSpec, Transition, UIState } from '@ade/contracts';

/** What using a drawn shape has shown so far. */
export interface DrawnFinding {
    readonly action: ActionSpec;
    readonly status: 'Candidate' | 'Confirmed' | 'Inert';
    readonly effects: readonly string[];
    readonly attemptIds: readonly string[];
    readonly evidenceIds: readonly string[];
    /** Next click that would tell its effect apart from a click beside it. */
    readonly question: { readonly start: UIState; readonly action: ActionSpec } | undefined;
}
interface Use {
    readonly from: UIState;
    readonly edge: Transition;
}
function keyOf({ to, effect }: Transition): string {
    return JSON.stringify([to, effect]);
}

/** Clicks on the canvases of a run, compared with clicks on the empty part of the same canvas. */
class Clicks {
    readonly #uses = new Map<string, Use[]>();
    readonly #offered = new Map<string, UIState[]>();
    readonly #blanks = new Map<string, ActionSpec>();
    readonly shapes = new Map<string, ActionSpec>();

    constructor(states: readonly UIState[], transitions: readonly Transition[]) {
        for (const state of states)
            for (const action of state.observation.actions) this.#offer(state, action);
        const byId = new Map(states.map((state) => [state.id, state]));
        for (const edge of transitions) {
            const from = byId.get(edge.from);
            if (!from || !this.shapes.has(edge.actionId)) continue;
            const uses = this.#uses.get(edge.actionId) ?? [];
            uses.push({ from, edge });
            this.#uses.set(edge.actionId, uses);
        }
    }
    #offer(state: UIState, action: ActionSpec): void {
        const { visual, id } = action;
        if (!visual) return;
        if (!this.shapes.has(id)) this.shapes.set(id, action);
        if (visual.kind === 'blank') this.#blanks.set(visual.surface, action);
        const states = this.#offered.get(id) ?? [];
        states.push(state);
        this.#offered.set(id, states);
    }
    uses({ id }: ActionSpec): readonly Use[] {
        return this.#uses.get(id) ?? [];
    }
    /** The empty part of the canvas, when the screen offers one apart from the shape. */
    beside({ visual, id }: ActionSpec, state: UIState): ActionSpec | undefined {
        const blank = visual && this.#blanks.get(visual.surface);
        const offered = state.observation.actions.some((a) => a.id === blank?.id);
        return blank && blank.id !== id && offered ? blank : undefined;
    }
    /** Results of a click beside the shape. Undefined while nobody has clicked there. */
    baseline(action: ActionSpec, state: UIState): ReadonlySet<string> | undefined {
        const blank = this.beside(action, state);
        if (!blank) return new Set();
        const same = this.uses(blank).filter(({ from }) => from.id === state.id);
        return same.length === 0 ? undefined : new Set(same.map(({ edge }) => keyOf(edge)));
    }
    /** A screen on which the empty part was used but the shape was not. */
    comparable(action: ActionSpec): UIState | undefined {
        const used = new Set(this.uses(action).map(({ from }) => from.id));
        return this.#offered
            .get(action.id)
            ?.find((state) => !used.has(state.id) && this.baseline(action, state) !== undefined);
    }
}
function judge(clicks: Clicks, action: ActionSpec): DrawnFinding {
    const uses = clicks.uses(action);
    const visible = uses.filter(({ edge }) => edge.effect.trim() !== '');
    const own = visible.filter(({ from, edge }) => {
        const beside = clicks.baseline(action, from);
        return beside !== undefined && !beside.has(keyOf(edge));
    });
    const open = visible.find(({ from }) => clicks.baseline(action, from) === undefined);
    const cited = own.length > 0 ? own : uses;
    const status = own.length > 0 ? 'Confirmed' : uses.length > 0 && !open ? 'Inert' : 'Candidate';
    return {
        action,
        status,
        effects: [...new Set(own.map(({ edge }) => edge.effect))],
        attemptIds: cited.map(({ edge }) => edge.attemptId),
        evidenceIds: [...new Set(cited.flatMap(({ edge }) => edge.evidenceIds))],
        question: status === 'Candidate' && open ? ask(clicks, action, open.from) : undefined,
    };
}
function ask(clicks: Clicks, action: ActionSpec, from: UIState): DrawnFinding['question'] {
    const start = clicks.comparable(action);
    if (start) return { start, action };
    const blank = clicks.beside(action, from);
    return blank && { start: from, action: blank };
}
/** A shape is confirmed by a result that a click beside it does not have. */
export function drawnFindings(
    states: readonly UIState[],
    transitions: readonly Transition[]
): readonly DrawnFinding[] {
    const clicks = new Clicks(states, transitions);
    return [...clicks.shapes.values()].map((action) => judge(clicks, action));
}
