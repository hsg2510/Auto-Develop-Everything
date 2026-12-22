import { expect, it } from 'vitest';
import type { Transition, UIState } from '@ade/contracts';
import { drawnFindings, planScenarios } from './index.js';
import { control, edge, screen } from './testing/state.js';

function drawn(id: string, kind: 'shape' | 'blank' = 'shape') {
    return control(id, id, {
        role: 'graphic',
        context: 'canvas Plan',
        visual: {
            surface: 'c_1',
            kind,
            area: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
            point: { x: 0.2, y: 0.2 },
            tone: '#cc4444',
            view: { width: 1280, height: 720, scale: 1 },
        },
    });
}
const canvas = [drawn('hall'), drawn('stain'), drawn('floor', 'blank')];
const calm = screen('calm', canvas);
const chosen = screen('chosen', [...canvas, control('close', 'Close')]);
function quiet(from: string, id: string): Transition {
    return { ...edge(from, id, from), effect: '' };
}
function judge(transitions: readonly Transition[], states: readonly UIState[] = [calm, chosen]) {
    const found = drawnFindings(states, transitions);
    return Object.fromEntries(found.map(({ action, status }) => [action.id, status]));
}

it('calls a shape a candidate until it was used', () => {
    expect(judge([])).toEqual({ hall: 'Candidate', stain: 'Candidate', floor: 'Candidate' });
});
it('confirms a shape only against a click beside it', () => {
    const effect = edge('calm', 'hall', 'chosen');
    expect(judge([effect])).toMatchObject({ hall: 'Candidate' });
    expect(judge([effect, quiet('calm', 'floor')])).toMatchObject({
        hall: 'Confirmed',
        floor: 'Inert',
    });
});
it('does not credit a decoration with what a click anywhere does', () => {
    const cleared = edge('chosen', 'stain', 'calm');
    const beside = edge('chosen', 'floor', 'calm');
    expect(judge([cleared, beside])).toMatchObject({ stain: 'Inert', floor: 'Confirmed' });
    expect(judge([cleared])).toMatchObject({ stain: 'Candidate' });
});
it('needs no comparison where the canvas has no empty part', () => {
    const full = [screen('calm', [drawn('hall')]), screen('chosen', [drawn('hall')])];
    expect(judge([edge('calm', 'hall', 'chosen')], full)).toEqual({ hall: 'Confirmed' });
});
it('plans the click that settles the question', () => {
    const input = { runId: 'run', role: 'guest', features: [], proposals: [], owned: [] };
    const plan = (transitions: readonly Transition[], experiments = true) =>
        planScenarios({ ...input, states: [calm, chosen], transitions, experiments }).map(
            ({ steps }) => steps.map(({ stateId, actionId }) => [stateId, actionId])
        );
    const cleared = edge('chosen', 'stain', 'calm');
    // Where a click beside it is known to do nothing, the shape itself is used.
    expect(plan([cleared, quiet('calm', 'floor')])).toEqual([[['calm', 'stain']]]);
    expect(plan([cleared])).toEqual([[['chosen', 'floor']]]);
    expect(plan([cleared], false)).toEqual([]);
    expect(plan([cleared, quiet('calm', 'floor'), quiet('calm', 'stain')])).toEqual([
        [['chosen', 'floor']],
    ]);
});
