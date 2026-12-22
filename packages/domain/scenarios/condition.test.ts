import { describe, expect, it } from 'vitest';
import {
    conditionRuleSchema,
    type ActionSpec,
    type Transition,
    type UIState,
} from '@ade/contracts';
import { conditions, planScenarios } from './index.js';
import { control, field, screen } from './testing/state.js';

type Values = ReadonlyMap<string, string>;
interface Page {
    readonly controls: readonly ActionSpec[];
    /** Controls that are locked or missing until the values are right. */
    readonly rules: Readonly<Record<string, (values: Values) => boolean>>;
    readonly hidden?: readonly string[];
}
const box = (id: string, name: string) =>
    control(id, name, { role: 'checkbox', context: 'section A' });
function options(slot: string, names: readonly string[]): readonly ActionSpec[] {
    return names.map((option, index) =>
        control(slot + '-' + String(index), slot, {
            kind: 'select',
            role: 'combobox',
            option,
            selected: index === 0,
            context: 'section A',
        })
    );
}
function slotOf({ kind, name, id }: ActionSpec): string {
    return kind === 'select' ? name : id;
}
/** What the page looks like with the given values. */
function show({ controls, rules, hidden = [] }: Page, values: Values): UIState {
    const actions = controls.flatMap((action): ActionSpec[] => {
        const open = rules[action.id]?.(values) ?? true;
        if (!open && hidden.includes(action.id)) return [];
        const value = values.get(slotOf(action));
        const locked = open ? action : { ...action, disabled: true };
        if (action.kind === 'fill') return [{ ...locked, filled: value !== undefined }];
        if (action.expanded !== undefined) return [{ ...locked, expanded: value !== undefined }];
        // Like in a browser, only a ticked box says so.
        if (action.role === 'checkbox')
            return [value === undefined ? locked : { ...locked, checked: true }];
        if (action.kind !== 'select') return [locked];
        return [
            {
                ...locked,
                selected: value === undefined ? action.selected === true : value === action.id,
            },
        ];
    });
    const id = ['s', ...[...values].flat().toSorted()].join('-');
    return screen(id, actions);
}
/** Carries out every plan until the planner has no further question. */
function investigate(page: Page) {
    const states = new Map<string, UIState>();
    const transitions: Transition[] = [];
    const known: string[] = [];
    const visit = (values: Values, path: readonly string[]) => {
        const state = { ...show(page, values), path: [...path] };
        if (!states.has(state.id)) states.set(state.id, state);
        return state;
    };
    const starts = new Map([[visit(new Map(), []).id, new Map<string, string>()]]);
    for (const { id } of page.controls.filter(({ expanded }) => expanded !== undefined))
        starts.set(visit(new Map([[id, id]]), [id]).id, new Map([[id, id]]));
    for (let round = 0; round < 40; round++) {
        const input = { runId: 'run', role: 'guest', features: [], proposals: [], owned: [] };
        const harmless = page.controls.filter((a) => a.role === 'checkbox').map(({ id }) => id);
        const plans = planScenarios({
            ...input,
            states: [...states.values()],
            transitions,
            known,
            harmless,
            experiments: true,
        }).filter(({ goal }) => goal.includes('조건') || goal.includes('함께'));
        if (plans.length === 0) break;
        for (const { id, steps } of plans) {
            known.push(id);
            const values = new Map(starts.get(steps[0]?.stateId ?? ''));
            let from = visit(values, [...values.keys()]);
            for (const [index, { actionId }] of steps.entries()) {
                const action = from.observation.actions.find((a) => a.id === actionId);
                // Like in the browser: a plan ends where a control is not available.
                if (!action || action.disabled) break;
                values.set(slotOf(action), action.id);
                const to = visit(
                    values,
                    steps.slice(0, index + 1).map((s) => s.actionId)
                );
                const key = [id, String(index)].join('-');
                transitions.push({
                    id: 't-' + key,
                    attemptId: 'a-' + key,
                    from: from.id,
                    to: to.id,
                    actionId,
                    effect: 'changed',
                    evidenceIds: ['e'],
                });
                from = to;
            }
        }
    }
    const rules = conditions([...states.values()], transitions, 'guest');
    for (const rule of rules) {
        expect(conditionRuleSchema.safeParse(rule).success).toBe(true);
        // A trial says something about a setting that the rule names.
        const varied = rule.trials.flatMap(({ without }) => without ?? []);
        expect(rule.factors.map(({ actionId }) => actionId)).toEqual(
            expect.arrayContaining(varied)
        );
    }
    return { rules, plans: known.length, steps: transitions.length };
}
function summary({ rules }: ReturnType<typeof investigate>) {
    return rules.map(({ name, factors, status, reproduced, otherwise }) => ({
        name,
        otherwise,
        needs: factors.map((f) => (f.value === null ? f.name : f.name + '=' + f.value)).toSorted(),
        proven: status === 'Supported' && reproduced,
    }));
}
const text = (id: string, name: string) => field(id, name, { context: 'section A' });
const go = (id: string, name: string) => control(id, name, { context: 'section A' });

describe('conditions with several settings', () => {
    it('finds exactly the settings that a control needs at the same time', () => {
        const page: Page = {
            controls: [
                text('t', 'Title'),
                text('u', 'Note'),
                box('c', 'Agree'),
                go('x', 'Preview'),
            ],
            rules: { x: (v) => v.has('t') && v.has('c') },
        };
        const result = investigate(page);
        expect(summary(result)).toEqual([
            { name: 'Preview', otherwise: 'disabled', needs: ['Agree', 'Title'], proven: true },
        ]);
        const [rule] = result.rules;
        expect(rule?.trials.map(({ without, available }) => [without, available])).toEqual([
            [null, true],
            ['t', false],
            ['c', false],
        ]);
        for (const trial of rule?.trials ?? []) {
            expect(new Set(trial.attemptIds).size).toBeGreaterThanOrEqual(2);
            expect(trial.evidenceIds.length).toBeGreaterThan(0);
        }
    });
    it('separates several rules among many unrelated settings', () => {
        const page: Page = {
            controls: [
                ...['a', 'b', 'c', 'd', 'e'].map((id) => text(id, 'Text ' + id)),
                ...['p', 'q', 'r'].map((id) => box(id, 'Box ' + id)),
                ...options('Kind', ['Choose', 'Small', 'Large', 'Custom']),
                go('x', 'First'),
                go('y', 'Second'),
                go('z', 'Third'),
                go('w', 'Always'),
            ],
            rules: {
                x: (v) => v.has('a') && v.has('p') && v.has('e'),
                y: (v) => v.get('Kind') === 'Kind-3' && v.has('b'),
                z: (v) => v.has('q'),
            },
        };
        const result = investigate(page);
        expect(summary(result)).toEqual([
            {
                name: 'First',
                otherwise: 'disabled',
                needs: ['Box p', 'Text a', 'Text e'],
                proven: true,
            },
            {
                name: 'Second',
                otherwise: 'disabled',
                needs: ['Kind=Custom', 'Text b'],
                proven: true,
            },
            { name: 'Third', otherwise: 'disabled', needs: ['Box q'], proven: true },
        ]);
        expect(result.plans).toBeLessThan(70);
    });
    it('narrows many settings down with few experiments', () => {
        const page: Page = {
            controls: [
                text('a', 'Name'),
                ...options('Mount', ['Choose', 'Wall', 'Floor', 'Ceiling']),
                text('b', 'Weight'),
                ...options('From', ['Choose', 'North', 'South', 'East']),
                text('c', 'Contact'),
                box('p', 'Night'),
                ...options('Size', ['Choose', 'Small', 'Middle', 'Large']),
                box('q', 'Catalogue'),
                text('d', 'Remark'),
                go('x', 'Guard plan'),
                go('y', 'Print offer'),
            ],
            rules: {
                x: (v) => v.has('p') && v.get('Size') === 'Size-3',
                y: (v) => v.has('q'),
            },
            hidden: ['x'],
        };
        const result = investigate(page);
        expect(summary(result)).toEqual([
            {
                name: 'Print offer',
                otherwise: 'disabled',
                needs: ['Catalogue'],
                proven: true,
            },
            {
                name: 'Guard plan',
                otherwise: 'absent',
                needs: ['Night', 'Size=Large'],
                proven: true,
            },
        ]);
        expect(result.steps).toBeLessThan(90);
    });
    it('explains a control once, although an open area shows it again', () => {
        const page: Page = {
            controls: [text('t', 'Title'), box('c', 'Agree'), go('x', 'Preview')],
            rules: { x: (v) => v.has('t') && v.has('c') },
        };
        const more = control('m', 'More', { expanded: false });
        const alone = investigate(page);
        const twice = investigate({ ...page, controls: [...page.controls, more] });
        expect(summary(twice)).toEqual([
            { name: 'Preview', otherwise: 'disabled', needs: ['Agree', 'Title'], proven: true },
        ]);
        expect(twice.steps).toBe(alone.steps);
    });
    it('knows whether the option matters or only that one was chosen', () => {
        const page: Page = {
            controls: [
                ...options('Hall', ['Choose', 'North', 'South']),
                text('n', 'Seats'),
                go('x', 'Reserve'),
            ],
            rules: { x: (v) => v.has('Hall') && v.has('n') },
        };
        expect(summary(investigate(page))).toEqual([
            { name: 'Reserve', otherwise: 'disabled', needs: ['Hall', 'Seats'], proven: true },
        ]);
    });
    it('finds a control that only appears, and a field that unlocks another one', () => {
        const page: Page = {
            controls: [
                box('c', 'Guide'),
                box('d', 'Evening'),
                text('n', 'Language'),
                go('x', 'Book guide'),
            ],
            rules: { x: (v) => v.has('c') && v.has('d'), n: (v) => v.has('c') },
            hidden: ['x'],
        };
        expect(summary(investigate(page)).toSorted((a, b) => a.name.localeCompare(b.name))).toEqual(
            [
                {
                    name: 'Book guide',
                    otherwise: 'absent',
                    needs: ['Evening', 'Guide'],
                    proven: true,
                },
                { name: 'Language', otherwise: 'disabled', needs: ['Guide'], proven: true },
            ]
        );
    });
    it('reports two ways that work on their own as two rules', () => {
        const page: Page = {
            controls: [text('a', 'Name'), text('b', 'Number'), go('x', 'Find')],
            rules: { x: (v) => v.has('a') || v.has('b') },
        };
        expect(summary(investigate(page)).map(({ needs, proven }) => [needs, proven])).toEqual([
            [['Name'], true],
            [['Number'], true],
        ]);
    });
});
describe('what is not a condition', () => {
    const page: Page = {
        controls: [text('t', 'Title'), box('c', 'Agree'), go('x', 'Preview')],
        rules: { x: (v) => v.has('t') && v.has('c') },
    };
    it('claims nothing that was only seen once', () => {
        const states = [
            show(page, new Map()),
            show(
                page,
                new Map([
                    ['t', 't'],
                    ['c', 'c'],
                ])
            ),
        ];
        const [rule] = conditions(states, [], 'guest');
        expect(rule).toMatchObject({ status: 'Proposed', reproduced: false });
        expect(rule?.trials.map(({ without }) => without)).toEqual([null]);
    });
    it('ignores a control that something else has unlocked', () => {
        const locked = screen('one', [
            text('t', 'Title'),
            control('x', 'Next', { disabled: true }),
        ]);
        const open = screen('two', [text('t', 'Title'), control('x', 'Next')]);
        expect(conditions([locked, open], [], 'guest')).toEqual([]);
    });
    it('does not trust a combination with different outcomes', () => {
        const set = new Map([
            ['t', 't'],
            ['c', 'c'],
        ]);
        const twice = show(page, set);
        const other = { ...show({ ...page, rules: { x: () => false } }, set), id: 'other' };
        const [rule] = conditions([show(page, new Map()), twice, other], [], 'guest');
        expect(rule?.status).toBe('Proposed');
    });
    it('plans no experiment with a box that may have changed something', () => {
        const input = { runId: 'run', role: 'guest', features: [], proposals: [], owned: [] };
        const states = [show(page, new Map())];
        const plan = { ...input, states, transitions: [], experiments: true };
        expect(planScenarios(plan)).toEqual([]);
        expect(planScenarios({ ...plan, harmless: ['c'], experiments: false })).toEqual([]);
        const [first] = planScenarios({ ...plan, harmless: ['c'] });
        expect(first?.steps.map(({ actionId, effect }) => [actionId, effect])).toEqual([
            ['t', 'input'],
            ['c', 'ui'],
        ]);
    });
});
