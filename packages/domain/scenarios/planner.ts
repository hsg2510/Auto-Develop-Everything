import type {
    ActionSpec,
    Effect,
    FeatureRecord,
    PlanRecord,
    Transition,
    UIState,
} from '@ade/contracts';
import {
    expectedEffect,
    formsOf,
    realOption,
    recordOf,
    statesFor,
    usable,
    delivers,
    walled,
    type Field,
    type FormGroup,
} from './controls.js';
import { drawnFindings } from './drawn.js';
import { mentions } from './marker.js';
import { compare, stableId } from './snapshot.js';
import { trips } from './trials.js';
import { detours } from './ways.js';

export interface PlanProposal {
    readonly goal: string;
    readonly actionIds: readonly string[];
    readonly stateId: string;
}
export interface PlanningInput {
    readonly runId: string;
    readonly role: string;
    readonly states: readonly UIState[];
    readonly transitions: readonly Transition[];
    readonly features: readonly FeatureRecord[];
    readonly proposals: readonly PlanProposal[];
    // What the code of the service asks for. Tried like the experiments of the exploration.
    readonly premises?: readonly PlanProposal[];
    // Markers of records that this run created.
    readonly owned: readonly string[];
    // Plans that already exist. They no longer take up room in the result.
    readonly known?: readonly string[];
    // Controls that already changed data. They are never used twice, so no plan can finish them.
    readonly sent?: readonly string[];
    // Controls that were used without network access for changes and did not ask for any.
    readonly harmless?: readonly string[];
    // Look for controls that need several settings at once, and for shorter ways.
    readonly experiments?: boolean;
    // The user accepts lasting changes, so a form may also be sent to other people.
    readonly live?: boolean;
}

const maxPlans = 12;
const maxSteps = 12;
const rules = [
    'form',
    'owned',
    'revisit',
    'model',
    'source',
    'drawn',
    'shortcut',
    'condition',
] as const;
const origins: Partial<Record<(typeof rules)[number], PlanRecord['origin']>> = {
    revisit: 'observed',
    model: 'model',
    source: 'source',
};
interface Draft {
    readonly rule: (typeof rules)[number];
    readonly goal: string;
    readonly start: UIState;
    readonly actions: readonly ActionSpec[];
    // Set when the same steps are planned once more.
    readonly round?: number;
}

/** What the observations say about one session role. */
class Atlas {
    readonly states: readonly UIState[];
    readonly #edges = new Map<string, Set<string>>();
    // Where a control led from any screen. Links lead to the same page wherever they appear.
    readonly #targets = new Map<string, Set<string>>();
    readonly #names = new Map<string, string>();
    readonly #harmless: ReadonlySet<string>;

    constructor(private readonly input: PlanningInput) {
        this.#harmless = new Set(input.harmless);
        const own = statesFor(input.role, input.states);
        this.states = own.filter((state) => state.observation.stable && !walled(state));
        const mine = new Set(own.map(({ id }) => id));
        const others = input.states.filter(({ id }) => !mine.has(id));
        const foreign = new Set(others.map(({ id }) => id));
        for (const edge of input.transitions) {
            const { from, to, actionId } = edge;
            // The same link may lead somebody else to another screen.
            if (foreign.has(to)) continue;
            const key = JSON.stringify([from, actionId]);
            this.#edges.set(key, (this.#edges.get(key) ?? new Set()).add(to));
            this.#targets.set(actionId, (this.#targets.get(actionId) ?? new Set()).add(to));
        }
        for (const feature of input.features)
            for (const id of feature.actionIds) this.#names.set(id, feature.name);
    }
    explored(actionId: string): boolean {
        return this.#targets.has(actionId);
    }
    leaves(state: UIState, action: ActionSpec): boolean {
        return this.#edges.has(JSON.stringify([state.id, action.id]));
    }
    #results(stateId: string, { id, href }: ActionSpec): readonly string[] {
        const known = this.#edges.get(JSON.stringify([stateId, id]));
        return [...(known ?? (href === undefined ? [] : this.#targets.get(id)) ?? [])];
    }
    /** The only known result of a step, or null while it is unknown or varies. */
    after(stateId: string, action: ActionSpec): string | null {
        const results = this.#results(stateId, action);
        return results.length === 1 ? (results[0] ?? null) : null;
    }
    /** Screens on which a scenario can go on. Only a link is sure to leave the screen. */
    next(state: UIState, action: ActionSpec): readonly UIState[] {
        const results = new Set(this.#results(state.id, action));
        if (results.size === 0) return action.href === undefined ? [state] : [];
        return this.states.filter(({ id }) => results.has(id));
    }
    name(action: ActionSpec): string {
        return this.#names.get(action.id) ?? (action.name || action.role);
    }
    ownerOf(action: ActionSpec): string | undefined {
        const region = recordOf(action.context) ?? '';
        return this.input.owned.find((marker) => mentions(region + ' / ' + action.name, marker));
    }
    effect(action: ActionSpec): Effect {
        if (this.#harmless.has(action.id)) return 'ui';
        return this.#delivers(action) ? 'create' : expectedEffect(action);
    }
    #delivers(action: ActionSpec): boolean {
        return this.input.live === true && !action.ambiguous && delivers(action);
    }
    /** Entering a value changes nothing by itself. A box has to have proven that. */
    repeatable(action: ActionSpec): boolean {
        const { kind } = action;
        const known = kind === 'fill' || kind === 'select' || this.#harmless.has(action.id);
        return known && this.touchable(action);
    }
    /** Records of other people may be read, but no plan changes them. */
    touchable(action: ActionSpec): boolean {
        if (!usable(action) && !this.#delivers(action)) return false;
        const harmless = ['read', 'ui'].includes(expectedEffect(action));
        return (
            harmless || recordOf(action.context) === undefined || this.ownerOf(action) !== undefined
        );
    }
}

function step(field: Field): ActionSpec | undefined {
    const [first] = field.actions;
    if (first?.kind === 'fill') return first.disabled ? undefined : first;
    // A preselected real option already satisfies the field.
    return field.complete ? undefined : field.actions.find((action) => realOption(action));
}
/** Required fields always take part. Optional ones are dropped when a form is too long. */
function formSteps(form: FormGroup): readonly ActionSpec[] | undefined {
    const steps = form.fields.flatMap((field) => {
        const action = step(field);
        return action ? [{ action, required: field.required }] : [];
    });
    const required = steps.filter((item) => item.required).length;
    let optional = maxSteps - 1 - required;
    if (optional < 0) return;
    return steps.filter((item) => item.required || optional-- > 0).map((item) => item.action);
}
function submittable(form: FormGroup): boolean {
    // Sending a form with an untouched credential field would be a failed login attempt.
    return form.fields.every((field) =>
        field.actions.every((action) => !action.sensitive && !action.ambiguous)
    );
}
function submitted(atlas: Atlas, submit: ActionSpec): boolean {
    return atlas.states.some(
        (state) =>
            atlas.leaves(state, submit) &&
            formsOf(state)
                .filter((form) => form.submits.some((action) => action.id === submit.id))
                .every((form) => form.fields.every((field) => field.complete))
    );
}
function formDrafts(atlas: Atlas): readonly Draft[] {
    const seen = new Set<string>();
    return atlas.states.flatMap((start) =>
        formsOf(start)
            .filter((form) => submittable(form))
            .flatMap((form) => form.submits.map((submit) => ({ form, submit })))
            .flatMap(({ form, submit }): Draft[] => {
                const place = /(?:^| \/ )(?:alert)?dialog\b/iu.test(form.key) ? '' : start.template;
                const fields = form.fields.map((field) => field.actions[0]?.id);
                const key = JSON.stringify([place, submit.id, fields]);
                // Later states only differ in what has been typed so far.
                if (seen.has(key)) return [];
                seen.add(key);
                const steps = formSteps(form);
                const actions = [...(steps ?? []), submit];
                if (
                    !steps ||
                    expectedEffect(submit) === 'delete' ||
                    actions.some((action) => !atlas.touchable(action)) ||
                    submitted(atlas, submit)
                )
                    return [];
                const goal = '필요한 값을 채우고 ‘' + atlas.name(submit) + '’ 결과 확인';
                return [{ rule: 'form', goal, start, actions }];
            })
    );
}

function submitIds(state: UIState): ReadonlySet<string> {
    return new Set(formsOf(state).flatMap((form) => form.submits.map((action) => action.id)));
}
function signature(action: ActionSpec, marker: string): string {
    const text = [action.kind, action.role, action.name, action.context];
    return JSON.stringify(text).replaceAll(marker, '');
}
function ownedDrafts(atlas: Atlas): readonly Draft[] {
    const seen = new Set<string>();
    const drafts: Draft[] = [];
    const candidates = atlas.states.flatMap((start) => {
        const submits = submitIds(start);
        return start.observation.actions.flatMap((action) => {
            const marker = atlas.ownerOf(action);
            return marker === undefined || submits.has(action.id)
                ? []
                : [{ start, action, marker }];
        });
    });
    // One record is enough to try a control that every record offers.
    for (const { action, marker } of candidates)
        if (atlas.explored(action.id)) seen.add(signature(action, marker));
    for (const { start, action, marker } of candidates) {
        const key = signature(action, marker);
        // Removal belongs to the cleanup, which runs after the scenarios.
        const excluded =
            action.disabled || !atlas.touchable(action) || expectedEffect(action) === 'delete';
        const operable =
            action.kind === 'click' ||
            (action.kind === 'select' && action.selected !== true && realOption(action));
        if (excluded || !operable || seen.has(key)) continue;
        seen.add(key);
        const goal = '직접 만든 ' + marker + ' 항목에서 ‘' + atlas.name(action) + '’ 확인';
        drafts.push({ rule: 'owned', goal, start, actions: [action] });
    }
    return drafts;
}

function revisitDrafts(atlas: Atlas): readonly Draft[] {
    const blocked = new Set<string>();
    const drafts = new Map<string, Draft>();
    for (const start of atlas.states) {
        // A submit that waits for its own fields is covered by the form rule.
        const submits = submitIds(start);
        for (const action of start.observation.actions) {
            if (action.kind !== 'click' || submits.has(action.id)) continue;
            if (action.disabled) blocked.add(action.id);
            else if (
                blocked.has(action.id) &&
                !drafts.has(action.id) &&
                !atlas.explored(action.id) &&
                atlas.touchable(action) &&
                expectedEffect(action) !== 'delete'
            ) {
                const goal = '조건이 갖춰진 뒤 ‘' + atlas.name(action) + '’ 다시 시도';
                drafts.set(action.id, { rule: 'revisit', goal, start, actions: [action] });
            }
        }
    }
    return [...drafts.values()];
}

/** Finds each control on the screen that the steps before it lead to. */
function walk(atlas: Atlas, start: UIState, ids: readonly string[]): readonly ActionSpec[] {
    const actions: ActionSpec[] = [];
    let screens: readonly UIState[] = [start];
    for (const id of ids) {
        const found = screens.flatMap((state) =>
            state.observation.actions
                .filter((a) => a.id === id)
                .map((action) => ({ state, action }))
        );
        // The same control may be ready on one of the possible screens only.
        const best = found.find(({ action }) => !action.disabled) ?? found[0];
        if (!best) return [];
        actions.push(best.action);
        screens = atlas.next(best.state, best.action);
    }
    return actions;
}
function proposedDrafts(
    atlas: Atlas,
    rule: 'model' | 'source',
    proposals: readonly PlanProposal[] = []
): readonly Draft[] {
    const drafts = new Map<string, Draft>();
    for (const proposal of proposals) {
        const draft = proposedDraft(atlas, rule, proposal);
        if (!draft) continue;
        // The model sees every variant of a page and often suggests the same for each of them.
        const key = JSON.stringify([draft.start.template, proposal.actionIds]);
        if (!drafts.has(key)) drafts.set(key, draft);
    }
    return [...drafts.values()];
}
function proposedDraft(
    atlas: Atlas,
    rule: 'model' | 'source',
    proposal: PlanProposal
): Draft | undefined {
    const start = atlas.states.find((state) => state.id === proposal.stateId);
    const goal = proposal.goal.trim().slice(0, 200);
    const ids = proposal.actionIds;
    if (!start || goal === '' || ids.length === 0 || ids.length > maxSteps) return;
    if (new Set(ids).size !== ids.length) return;
    const actions = walk(atlas, start, ids);
    if (actions[0]?.disabled !== false || actions.some((action) => !atlas.touchable(action)))
        return;
    if (actions.some((action) => expectedEffect(action) === 'delete')) return;
    return { rule, goal, start, actions };
}

function planId({ runId, role }: PlanningInput, { rule, start, actions, round }: Draft): string {
    const parts = [runId, role, rule, start.id, actions.map((action) => action.id)];
    return stableId('plan', round === undefined ? parts : [...parts, round]);
}
/** Clicks beside a drawn shape, or on it where that is known to do nothing. */
function drawnDrafts(atlas: Atlas, input: PlanningInput): readonly Draft[] {
    if (input.experiments !== true) return [];
    return drawnFindings(atlas.states, input.transitions).flatMap(
        ({ action, question }): Draft[] => {
            if (!question || !atlas.touchable(question.action)) return [];
            const goal = '‘' + action.name + '’의 결과를 빈 곳을 눌렀을 때와 비교';
            return [{ rule: 'drawn', goal, start: question.start, actions: [question.action] }];
        }
    );
}
/** Goes a known way without one of its steps. */
function shortcutDrafts(atlas: Atlas, input: PlanningInput): readonly Draft[] {
    if (input.experiments !== true) return [];
    const sent = new Set(input.sent);
    // A step that changed data belongs to no way.
    const free = input.transitions.filter(({ actionId }) => !sent.has(actionId));
    return detours(atlas.states, free)
        .filter(({ actions }) => actions.length <= maxSteps)
        .filter(({ actions }) => actions.every((action) => atlas.touchable(action)))
        .map(({ start, actions, target }) => {
            const goal = '‘' + atlas.name(target) + '’까지 가는 더 짧은 길 확인';
            return { rule: 'shortcut', goal, start, actions };
        });
}
function conditionDrafts(atlas: Atlas, input: PlanningInput): readonly Draft[] {
    if (input.experiments !== true) return [];
    const known = new Set(input.known);
    const { states } = atlas;
    return trips({
        states,
        transitions: input.transitions,
        repeatable: (action) => atlas.repeatable(action),
        known: (trip) => known.has(planId(input, { rule: 'condition', ...trip })),
    }).map((trip) => ({ rule: 'condition', ...trip }));
}

function expectation(action: ActionSpec): string {
    switch (expectedEffect(action)) {
        case 'input': {
            return '값이 반영됨';
        }
        case 'create': {
            return '새 항목 또는 오류 안내가 보임';
        }
        case 'update': {
            return '바뀐 상태 또는 오류 안내가 보임';
        }
        case 'read':
        case 'ui': {
            return '다음 화면이나 영역이 보임';
        }
        case 'delete':
        case 'external':
        case 'unknown': {
            return '화면 변화를 관찰함';
        }
    }
}
function record(atlas: Atlas, draft: Draft, input: PlanningInput): PlanRecord {
    const { rule, start, actions } = draft;
    let stateId: string | null = start.id;
    const steps = actions.map((action) => {
        const planned = {
            actionId: action.id,
            stateId,
            name: action.option === undefined ? action.name : action.name + ': ' + action.option,
            effect: atlas.effect(action),
            expect: expectation(action),
        };
        stateId = stateId === null ? null : atlas.after(stateId, action);
        return planned;
    });
    return {
        id: planId(input, draft),
        goal: draft.goal,
        origin: origins[rule] ?? 'rule',
        role: input.role,
        requires: [],
        steps,
        status: 'Planned',
        cursor: 0,
        reason: null,
    };
}

function rank(atlas: Atlas, { rule, start, actions }: Draft): readonly number[] {
    const repeated = actions.every((action) => atlas.explored(action.id));
    return [repeated ? 1 : 0, rules.indexOf(rule), start.path.length];
}

/** Ordered plans, those with an unexplored result first. Repeated calls agree on the IDs. */
export function planScenarios(input: PlanningInput): readonly PlanRecord[] {
    const atlas = new Atlas(input);
    const drafts = new Map<string, Draft>();
    for (const draft of [
        ...formDrafts(atlas),
        ...ownedDrafts(atlas),
        ...revisitDrafts(atlas),
        ...proposedDrafts(atlas, 'model', input.proposals),
        ...proposedDrafts(atlas, 'source', input.experiments === true ? input.premises : []),
        ...drawnDrafts(atlas, input),
        ...shortcutDrafts(atlas, input),
        ...conditionDrafts(atlas, input),
    ]) {
        // A proposal that repeats a rule adds nothing.
        const steps = draft.actions.map((action) => action.id);
        const key = JSON.stringify([draft.start.id, steps, draft.round]);
        if (!drafts.has(key)) drafts.set(key, draft);
    }
    const known = new Set(input.known);
    const sent = new Set(input.sent);
    return [...drafts.values()]
        .filter(({ actions }) => actions.every((action) => !sent.has(action.id)))
        .map((draft) => ({ order: rank(atlas, draft), plan: record(atlas, draft, input) }))
        .filter(({ plan }) => !known.has(plan.id))
        .toSorted((a, b) => compare(a.order, b.order))
        .slice(0, maxPlans)
        .map(({ plan }) => plan);
}
