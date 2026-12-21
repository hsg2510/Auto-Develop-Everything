import { expect, it } from 'vitest';
import type { Transition, UIState } from '@ade/contracts';
import { scenarios } from './index.js';

const state: UIState = {
    id: 'form',
    path: ['open', 'choose'],
    template: '/tasks',
    instances: [],
    evidenceIds: ['e'],
    observation: {
        actions: [
            {
                id: 'save',
                kind: 'click',
                role: 'button',
                name: 'Save',
                context: 'Task',
                ambiguous: false,
                disabled: false,
                sensitive: false,
            },
        ],
        url: 'https://example.com/tasks',
        title: 'Tasks',
        revision: 'r',
        headings: [],
        dialogs: ['Task form'],
        summary: '',
        network: [],
        stable: true,
    },
};
const next = { ...state, id: 'result' };
const edge: Transition = {
    id: 't',
    attemptId: 'a',
    from: 'form',
    to: 'result',
    effect: 'Added',
    actionId: 'save',
    evidenceIds: ['e'],
};
it('reports actual path, preserves distinct outcomes and removes duplicate replay rows', () => {
    const rows = scenarios(
        [state, next],
        [
            edge,
            { ...edge, id: 'replayed', attemptId: 'b' },
            { ...edge, id: 'alternate', effect: 'validation failed' },
        ]
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
        preconditions: ['/tasks', 'Task form'],
        actionIds: ['open', 'choose', 'save'],
        stateId: 'result',
        goal: 'Save',
        effect: 'Added',
    });
});
it('does not invent scenarios for unobserved effects or missing references', () => {
    expect(
        scenarios(
            [state, next],
            [
                { ...edge, effect: '' },
                { ...edge, evidenceIds: [] },
            ]
        )
    ).toEqual([]);
    expect(
        scenarios([state, { ...next, observation: { ...next.observation, stable: false } }], [edge])
    ).toEqual([]);
    expect(() => scenarios([state], [edge])).toThrow();
    expect(() => scenarios([state, next], [{ ...edge, actionId: 'absent' }])).toThrow();
});
