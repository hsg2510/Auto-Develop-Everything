import type { ActionSpec, HypothesisRecord, UIState } from '@ade/contracts';
import { formsOf, labelOf, regions, walled, type FormGroup } from './controls.js';
import { stableId } from './snapshot.js';
import { creation, entityOf } from './wording.js';

const readable: Readonly<Record<string, (value: string) => string>> = {
    required: () => '필수 값',
    min: (value) => value + ' 이상',
    max: (value) => value + ' 이하',
    minlength: (value) => value + '자 이상',
    maxlength: (value) => value + '자 이하',
    step: (value) => value + ' 단위',
    multiple: () => '여러 값 허용',
};

/** The record a form edits, taken from its label, its submit control or the page heading. */
export function formEntity(form: FormGroup, state: UIState): string | undefined {
    const labels = regions(form.key)
        .map((region) => labelOf(region))
        .toReversed();
    const { dialogs, headings } = state.observation;
    const created = form.submits.flatMap((action) => creation(action.name)?.subject ?? []);
    for (const label of [...labels, ...dialogs.toReversed()]) {
        const name = entityOf(label);
        if (name !== undefined) return name;
    }
    return created[0] ?? entityOf(headings[0] ?? '');
}

function hypothesis(
    state: UIState,
    name: string,
    action: ActionSpec,
    constraint: string
): HypothesisRecord | undefined {
    const [kind = '', value = ''] = constraint.split('=');
    const words = readable[kind]?.(value);
    if (words === undefined || value.includes('[private]')) return;
    // The declared text stays in the rule so that experiments can be matched.
    const declared = value === '' ? kind : constraint;
    return {
        // The same field in a later state is the same hypothesis.
        id: stableId('hyp', [name, action.id, constraint]),
        origin: 'rule',
        stateId: state.id,
        actionId: action.id,
        entity: name,
        rule: action.name + ': ' + words + ' (' + declared + ')',
        status: 'Proposed',
        evidenceIds: [...state.evidenceIds],
    };
}

/** One unproven rule per declared constraint. Only an experiment can support it. */
export function hypothesesFor(state: UIState): readonly HypothesisRecord[] {
    if (walled(state)) return [];
    const found = formsOf(state).flatMap((form) => {
        const name = formEntity(form, state);
        if (name === undefined) return [];
        return form.fields.flatMap(({ actions: [action] }) =>
            !action || action.sensitive || action.ambiguous
                ? []
                : (action.constraints ?? []).flatMap(
                      (constraint) => hypothesis(state, name, action, constraint) ?? []
                  )
        );
    });
    return [...new Map(found.map((item) => [item.id, item])).values()];
}
