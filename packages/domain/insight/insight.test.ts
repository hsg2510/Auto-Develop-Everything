import { describe, expect, it } from 'vitest';
import {
    insightSchema,
    reportSchema,
    type ActionSpec,
    type Appearance,
    type Attempt,
    type FeatureRecord,
    type Observation,
    type ReportView,
    type Transition,
    type UIState,
} from '@ade/contracts';
import { deriveInsight } from './index.js';

const origin = 'https://example.com';
function control(id: string, name: string, patch: Partial<ActionSpec> = {}): ActionSpec {
    const plain = { disabled: false, ambiguous: false, sensitive: false };
    return { id, name, kind: 'click', role: 'button', context: '', ...plain, ...patch };
}
function screen(
    id: string,
    actions: readonly ActionSpec[],
    patch: Partial<UIState> & { readonly seen?: Partial<Observation> } = {}
): UIState {
    const { seen, ...rest } = patch;
    const template = rest.template ?? '/' + id;
    return {
        id,
        template,
        instances: [origin + template],
        evidenceIds: ['e'],
        path: [id],
        observation: {
            url: origin + template,
            title: '',
            revision: 'r-' + id,
            actions,
            dialogs: [],
            headings: [],
            summary: '',
            stable: true,
            network: [],
            ...seen,
        },
        ...rest,
    };
}
function feature(id: string, actionIds: readonly string[], path: readonly string[]): FeatureRecord {
    return {
        id,
        name: id,
        description: '',
        category: '',
        context: '',
        aliases: [],
        actionIds,
        stateIds: [],
        levels: ['Discovered'],
        confidence: 1,
        verdict: 'UNCHECKED',
        preconditions: [],
        inputs: [],
        constraints: [],
        expectedEffects: [],
        observedEffects: [],
        sideEffects: [],
        evidenceIds: ['e'],
        claims: [],
        paths: [path],
        checks: [],
    };
}
type Move = readonly [
    from: string,
    actionId: string,
    to: string,
    patch?: Partial<Attempt>,
    effect?: string,
];
function view(
    states: readonly UIState[],
    moves: readonly Move[],
    rest: Partial<ReportView> = {}
): ReportView {
    const limits = { maxActions: 9, maxAi: 0, maxDepth: 9, maxDurationMs: 9000, stagnation: 9 };
    const attempts = moves.map(
        ([from, actionId, , patch], index): Attempt => ({
            id: 'a' + String(index),
            kind: 'explore',
            actionId,
            from,
            featureId: null,
            effect: 'read',
            status: 'Observed',
            reason: null,
            startedAt: index,
            evidenceIds: ['e'],
            ...patch,
        })
    );
    const transitions = moves.map(
        ([from, actionId, to, , effect = 'changed'], index): Transition => ({
            id: 't' + String(index),
            from,
            to,
            actionId,
            attemptId: 'a' + String(index),
            effect,
            evidenceIds: ['e'],
        })
    );
    return {
        schemaVersion: 2,
        revision: 1,
        serviceId: 'svc',
        runId: 'run',
        url: origin,
        profile: 'test',
        strategy: 'mixed',
        scope: {
            serviceId: 'svc',
            origin,
            role: 'guest',
            isolated: false,
            allow: ['read'],
            environment: 'unknown',
            ai: false,
            screenshots: false,
            policyVersion: 1,
        },
        run: {
            version: 1,
            serviceId: 'svc',
            runId: 'run',
            seq: 1,
            used: 1,
            aiCalls: 0,
            stagnant: 0,
            startedAt: 0,
            stopReason: 'Exhausted',
            limits: { ...limits, workers: 1 },
        },
        durationMs: 1,
        partial: false,
        diagnostics: [],
        features: [],
        relations: [],
        states,
        transitions,
        attempts,
        evidence: [],
        scenarios: [],
        pending: [],
        discoveries: [],
        ...rest,
    };
}

const look = (patch: Partial<Appearance>): Appearance => ({
    view: { width: 1280, height: 720, scale: 1 },
    language: 'ko',
    typography: [],
    colors: [],
    spacing: [],
    radii: [],
    motions: [],
    ...patch,
});
const shape = (id: string, kind: 'shape' | 'blank') =>
    control(id, id, {
        role: 'graphic',
        visual: {
            surface: 'c1',
            kind,
            area: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
            point: { x: 0.2, y: 0.2 },
            tone: '#cc4444',
            view: { width: 1280, height: 720, scale: 1 },
        },
    });

describe('routes', () => {
    const detour = [control('guide', 'Guide'), control('short', 'Checklist')];
    const states = [
        screen('home', detour, { path: [] }),
        screen('guide', [control('next', 'Next')]),
        screen('list', [control('print', 'Print'), control('sign', 'Sign', { disabled: true })]),
    ];
    const long: readonly Move[] = [
        ['home', 'guide', 'guide'],
        ['guide', 'next', 'list'],
    ];
    const features = [
        feature('print', ['print'], ['guide', 'next', 'print']),
        feature('sign', ['sign'], ['guide', 'next', 'sign']),
    ];
    const routesOf = (moves: readonly Move[], list = features) =>
        deriveInsight(view(states, moves, { features: list })).routes;

    it('join observed steps into a shorter way than the one of the discovery', () => {
        const [route, ...others] = routesOf([...long, ['home', 'short', 'list']]);
        expect(others).toEqual([]);
        expect(route).toMatchObject({ featureId: 'print', discovered: 3, walked: false });
        expect(route?.steps.map(({ name }) => name)).toEqual(['Checklist', 'Print']);
    });
    it('say when the run itself went that way', () => {
        expect(routesOf(long)[0]).toMatchObject({ discovered: 3, walked: true });
        const found = [feature('print', ['print'], ['guide', 'next'])];
        expect(routesOf(long, found)[0]).toMatchObject({ discovered: 3, walked: true });
    });
    it('do not count the first way when it only showed a disabled control', () => {
        const form = [
            screen('home', [control('tick', 'Agree'), control('go', 'Go', { disabled: true })], {
                path: [],
            }),
            screen('ready', [control('go', 'Go')], { path: ['tick'] }),
        ];
        const moves: readonly Move[] = [['home', 'tick', 'ready']];
        const lengths = (paths: readonly (readonly string[])[]) => {
            const [first = [], ...others] = paths;
            const found = { ...feature('go', ['go'], first), paths: [first, ...others] };
            const [route] = deriveInsight(view(form, moves, { features: [found] })).routes;
            return [route?.discovered, route?.steps.length];
        };
        expect(lengths([[], ['tick']])).toEqual([2, 2]);
        expect(lengths([[], ['other', 'tick']])).toEqual([3, 2]);
        expect(lengths([[]])).toEqual([2, 2]);
    });
    it('never lead through a change on the service or an unfinished attempt', () => {
        for (const patch of [
            { effect: 'create' },
            { effect: 'update' },
            { status: 'Failed' },
        ] as const)
            expect(routesOf([...long, ['home', 'short', 'list', patch]])[0]?.steps).toHaveLength(3);
        const proven = { effect: 'update', local: true } as const;
        expect(routesOf([...long, ['home', 'short', 'list', proven]])[0]?.steps).toHaveLength(2);
    });
    it('stay within the screens of one role', () => {
        const member = screen('desk', [control('print', 'Print')], { role: 'member' });
        const found = deriveInsight(
            view([...states, member], [...long, ['home', 'short', 'desk']], { features })
        );
        expect(found.routes.map(({ role, steps }) => [role, steps.length])).toEqual([['guest', 3]]);
    });
});

describe('entities', () => {
    const inside = 'form New project';
    const name = control('name', 'Name', {
        kind: 'fill',
        role: 'textbox',
        context: inside,
        fieldType: 'text',
        constraints: ['required', 'maxlength=40'],
    });
    const kind = (option: string) =>
        control('kind-' + option, 'Kind', {
            kind: 'select',
            role: 'combobox',
            context: inside,
            option,
        });
    const create = control('create', 'Create project', { context: inside, submit: true });
    const form = screen('form', [name, kind('Inside'), kind('Outside'), create]);
    const list = screen('list', [
        control('remove', 'Delete project'),
        control('find', 'Search', { context: 'form Search', submit: true }),
        control('term', 'Term', { kind: 'fill', role: 'textbox', context: 'form Search' }),
    ]);
    const features = [
        { ...feature('create', ['create'], []), levels: ['Discovered', 'Observed'] as const },
        feature('remove', ['remove'], []),
    ];

    it('describe a record by its form and by the controls that name it', () => {
        const { entities } = deriveInsight(view([form, list], [], { features }));
        expect(entities).toHaveLength(1);
        expect(entities[0]).toMatchObject({
            name: 'project',
            fields: [
                { name: 'Name', type: 'text', required: true },
                { name: 'Kind', type: 'select', options: ['Inside', 'Outside'] },
            ],
            operations: [
                { effect: 'create', featureId: 'create', observed: true },
                { effect: 'delete', featureId: 'remove', observed: false },
            ],
            guesses: [],
        });
        expect(entities[0]?.fields[0]?.rules.map(({ status }) => status)).toEqual([
            'Proposed',
            'Proposed',
        ]);
    });
    it('leave out secret fields', () => {
        const code = control('code', 'Code', {
            kind: 'fill',
            role: 'textbox',
            context: inside,
            sensitive: true,
        });
        const { entities } = deriveInsight(view([screen('form', [name, code, create])], []));
        expect(entities[0]?.fields.map((field) => field.name)).toEqual(['Name']);
    });
});

describe('designs', () => {
    it('add up the uses of all screens with the same window and language', () => {
        const states = [
            screen('one', [], { appearance: look({ spacing: [{ value: 8, uses: 2 }] }) }),
            screen('two', [], {
                appearance: look({
                    spacing: [
                        { value: 12, uses: 4 },
                        { value: 8, uses: 3 },
                    ],
                }),
            }),
            screen('three', [], {
                appearance: look({ language: 'en', spacing: [{ value: 8, uses: 1 }] }),
            }),
            screen('four', []),
        ];
        const { designs } = deriveInsight(view(states, []));
        expect(designs.map(({ language, stateIds }) => [language, stateIds])).toEqual([
            ['ko', ['one', 'two']],
            ['en', ['three']],
        ]);
        expect(designs[0]?.spacing).toEqual([
            { value: 8, uses: 5 },
            { value: 12, uses: 4 },
        ]);
    });
});

describe('live regions', () => {
    it('are listed once for all states of a page', () => {
        const live = [{ name: 'Clock', source: 'timer', change: 'replace' }] as const;
        const board = { template: '/board', seen: { live } };
        const found = deriveInsight(
            view([screen('one', [], board), screen('two', [], board), screen('three', [])], [])
        );
        expect(found.live).toEqual([
            { ...live[0], template: '/board', role: 'guest', stateIds: ['one', 'two'] },
        ]);
    });
});

describe('visuals', () => {
    const seen = {
        surfaces: [
            { id: 'c1', name: 'Plan', technique: '2d', picture: 'p1', moving: false },
        ] as const,
    };
    const states = [
        screen('plan', [shape('hall', 'shape'), shape('floor', 'blank')], { seen }),
        screen('chosen', [shape('hall', 'shape'), shape('floor', 'blank')], { seen }),
    ];
    it('keep the proof of a confirmed shape and the reason of an unused one', () => {
        const pending: ReportView['pending'] = [
            { stateId: 'plan', actionId: 'hall', reason: 'effect-unproven' },
        ];
        const unused = deriveInsight(view(states, [], { pending })).visuals;
        expect(unused[0]).toMatchObject({
            actionId: 'hall',
            surface: 'Plan',
            status: 'Candidate',
            reason: 'effect-unproven',
            attemptIds: [],
            evidenceIds: ['e'],
        });
        const used = view(
            states,
            [
                ['plan', 'hall', 'chosen'],
                ['plan', 'floor', 'plan', {}, ''],
            ],
            { features: [feature('hall', ['hall'], [])] }
        );
        const { visuals } = deriveInsight(used);
        expect(visuals).toMatchObject([
            { actionId: 'hall', featureId: 'hall', status: 'Confirmed', attemptIds: ['a0'] },
            { actionId: 'floor', featureId: null, status: 'Inert', attemptIds: ['a1'] },
        ]);
        // Every derived part also fits the contract of the report.
        expect(insightSchema.parse(deriveInsight(used)).visuals).toHaveLength(2);
        expect(reportSchema.safeParse(used).success).toBe(true);
    });
});
