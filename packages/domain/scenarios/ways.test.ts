import { expect, it } from 'vitest';
import type { Transition } from '@ade/contracts';
import { planScenarios } from './index.js';
import { control, edge, screen } from './testing/state.js';
import { detours, offersOf, placesOf } from './ways.js';

const legend = control('legend', 'Legend');
const hall = control('hall', 'Hall');
const size = control('size', 'Size');
const home = screen('home', [legend, hall]);
// The hall was tried only after the legend had been opened, so its details seem to be far away.
const opened = { ...screen('opened', [legend, hall]), path: ['legend'] };
const details = { ...screen('details', [legend, hall, size]), path: ['legend', 'hall'] };
const states = [home, opened, details];
const known = [edge('home', 'legend', 'opened'), edge('opened', 'hall', 'details')];
function plans(transitions: readonly Transition[], more: { sent?: string[]; off?: true } = {}) {
    const input = { runId: 'run', role: 'guest', features: [], proposals: [], owned: [], states };
    const { sent = [], off } = more;
    const found = planScenarios({ ...input, transitions, sent, experiments: off !== true });
    return found.map(({ steps }) => steps.map(({ stateId, actionId }) => [stateId, actionId]));
}

it('finds the closest screen that offers a control', () => {
    const places = placesOf(states, known);
    expect(places.map(({ state, steps }) => [state.id, steps.length])).toEqual([
        ['home', 0],
        ['opened', 1],
        ['details', 2],
    ]);
    expect(offersOf(places).get('hall')?.place.state.id).toBe('home');
    expect(offersOf(places).get('size')?.place.steps).toHaveLength(2);
});
it('tries a way without a step that the screen before it did not need', () => {
    expect(plans(known)).toEqual([[['home', 'hall']]]);
    expect(detours(states, known)[0]?.target.id).toBe('size');
    // Whatever came out of it, the answer is known now.
    expect(plans([...known, edge('home', 'hall', 'details')])).toEqual([]);
    expect(plans([...known, edge('home', 'hall', 'opened')])).toEqual([]);
});
it('repeats no step that changed data and stays out of a quick run', () => {
    expect(plans(known, { sent: ['hall'] })).toEqual([]);
    expect(plans(known, { off: true })).toEqual([]);
});
it('keeps a step that makes the next one possible', () => {
    const locked = screen('home', [legend, control('hall', 'Hall', { disabled: true })]);
    expect(detours([locked, opened, details], known)).toEqual([]);
    // Which settings are needed is a question for the experiments.
    const note = control('legend', 'Note', { kind: 'fill', role: 'textbox' });
    expect(detours([screen('home', [note, hall]), opened, details], known)).toEqual([]);
});
