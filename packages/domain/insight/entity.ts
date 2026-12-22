import type {
    ActionSpec,
    EntityModel,
    FeatureRecord,
    HypothesisRecord,
    ReportView,
    UIState,
} from '@ade/contracts';
import {
    entityOf,
    expectedEffect,
    formEntity,
    formsOf,
    hypothesesFor,
    labelOf,
    regions,
    sameSubject,
    stableId,
    type Field,
} from '@ade/scenarios';

type EntityField = EntityModel['fields'][number];
type Operation = EntityModel['operations'][number];
interface Draft {
    readonly name: string;
    readonly fields: Map<string, EntityField>;
    readonly operations: Map<string, Operation>;
    readonly guesses: Set<string>;
    readonly evidence: Set<string>;
}
const recorded = new Set(['create', 'read', 'update', 'delete']);

function fieldOf(
    { name, actions, required }: Field,
    rules: readonly HypothesisRecord[]
): EntityField | undefined {
    const [action] = actions;
    if (!action || action.sensitive) return undefined;
    const own = rules.filter(({ actionId }) => actions.some(({ id }) => id === actionId));
    return {
        actionId: action.id,
        name: name || action.role,
        type: action.kind === 'select' ? 'select' : (action.fieldType ?? 'text'),
        required,
        options: actions.flatMap(({ option }) => option ?? []),
        rules: own.map(({ rule, status, evidenceIds }) => ({ rule, status, evidenceIds })),
    };
}
/** Forms that save something describe a kind of record. A search form does not. */
function saves(actions: readonly ActionSpec[]): boolean {
    return actions.some((action) => ['create', 'update'].includes(expectedEffect(action)));
}

class Model {
    readonly #drafts: Draft[] = [];
    readonly #actions = new Map<string, ActionSpec>();
    constructor(private readonly view: ReportView) {
        for (const state of view.states) {
            for (const action of state.observation.actions)
                if (!this.#actions.has(action.id)) this.#actions.set(action.id, action);
            this.#learn(state);
        }
        for (const feature of view.features) this.#assign(feature);
        for (const { origin, entity, rule } of view.autonomy?.hypotheses ?? [])
            if (origin === 'inference') this.#entity(entity).guesses.add(rule);
    }
    #find(name: string): Draft | undefined {
        const exact = this.#drafts.find((draft) => draft.name === name);
        return exact ?? this.#drafts.find((draft) => sameSubject(draft.name, name));
    }
    #entity(name: string): Draft {
        const known = this.#find(name);
        if (known) return known;
        const draft = {
            name,
            fields: new Map<string, EntityField>(),
            operations: new Map<string, Operation>(),
            guesses: new Set<string>(),
            evidence: new Set<string>(),
        };
        this.#drafts.push(draft);
        return draft;
    }
    #learn(state: UIState): void {
        const tested = this.view.autonomy?.hypotheses.filter((h) => h.origin === 'rule');
        for (const form of formsOf(state)) {
            const name = saves(form.submits) ? formEntity(form, state) : undefined;
            if (name === undefined) continue;
            const draft = this.#entity(name);
            for (const id of state.evidenceIds) draft.evidence.add(id);
            for (const field of form.fields) {
                const found = fieldOf(field, tested ?? hypothesesFor(state));
                const key = JSON.stringify([field.name, found?.type]);
                if (found && !draft.fields.has(key)) draft.fields.set(key, found);
            }
            for (const submit of form.submits) this.#submit(draft, submit);
        }
    }
    #submit(draft: Draft, submit: ActionSpec): void {
        const feature = this.view.features.find((f) => f.actionIds.includes(submit.id));
        if (feature) this.#operate(draft, feature, submit);
    }
    /** The label of a control or of its surroundings tells which record it belongs to. */
    #assign(feature: FeatureRecord): void {
        const action = feature.actionIds.flatMap((id) => this.#actions.get(id) ?? [])[0];
        if (!action || action.kind === 'fill' || action.kind === 'select') return;
        const places = regions(action.context).toReversed();
        const names = [action.name, ...places.map((region) => labelOf(region))];
        for (const label of names) {
            const name = entityOf(label);
            const draft = name === undefined ? undefined : this.#find(name);
            if (!draft) continue;
            this.#operate(draft, feature, action);
            return;
        }
    }
    #operate({ operations, evidence }: Draft, feature: FeatureRecord, action: ActionSpec): void {
        const effect = expectedEffect(action);
        if (operations.has(feature.id) || !recorded.has(effect)) return;
        const observed = feature.levels.includes('Observed');
        if (observed) for (const id of feature.evidenceIds.slice(0, 20)) evidence.add(id);
        operations.set(feature.id, {
            effect:
                effect === 'create' || effect === 'update' || effect === 'delete' ? effect : 'read',
            featureId: feature.id,
            name: feature.name,
            observed,
        });
    }
    snapshot(): readonly EntityModel[] {
        return this.#drafts.map(({ name, fields, operations, guesses, evidence }) => ({
            id: stableId('entity', [name]),
            name,
            fields: [...fields.values()],
            operations: [...operations.values()],
            guesses: [...guesses],
            evidenceIds: [...evidence],
        }));
    }
}
/** Kinds of records that people work with, as far as forms and labels show them. */
export function entities(view: ReportView): readonly EntityModel[] {
    return new Model(view).snapshot();
}
