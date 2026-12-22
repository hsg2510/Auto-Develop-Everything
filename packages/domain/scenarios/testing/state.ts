import type { ActionSpec, Observation, Transition, UIState } from '@ade/contracts';

export function control(id: string, name: string, patch: Partial<ActionSpec> = {}): ActionSpec {
    return {
        id,
        name,
        kind: 'click',
        role: 'button',
        context: '',
        disabled: false,
        ambiguous: false,
        sensitive: false,
        ...patch,
    };
}
export function field(id: string, name: string, patch: Partial<ActionSpec> = {}): ActionSpec {
    return control(id, name, {
        kind: 'fill',
        role: 'textbox',
        fieldType: 'text',
        filled: false,
        constraints: [],
        ...patch,
    });
}
export function screen(
    id: string,
    actions: readonly ActionSpec[],
    patch: Partial<Observation> = {}
): UIState {
    return {
        id,
        template: '/work',
        instances: ['https://example.com/work'],
        evidenceIds: ['e-' + id],
        path: [],
        observation: {
            url: 'https://example.com/work',
            title: '',
            revision: 'r-' + id,
            actions,
            dialogs: [],
            headings: [],
            summary: '',
            stable: true,
            network: [],
            ...patch,
        },
    };
}
export function edge(from: string, actionId: string, to: string): Transition {
    const id = [from, actionId, to].join('-');
    return { id, from, to, actionId, attemptId: 'a-' + id, effect: 'changed', evidenceIds: ['e'] };
}
