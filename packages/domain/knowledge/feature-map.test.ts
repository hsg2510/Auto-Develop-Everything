import { expect, it } from 'vitest';
import {
    featureSchema,
    type ActionSpec,
    type Attempt,
    type Evidence,
    type Scope,
    type Transition,
    type UIState,
} from '@ade/contracts';
import { FeatureMap } from './index.js';

const scope: Scope = {
    serviceId: 'svc',
    origin: 'https://example.com',
    role: 'guest',
    isolated: false,
    allow: ['read'],
    ai: false,
    screenshots: false,
    policyVersion: 1,
    environment: 'unknown',
};
const proof: Evidence = {
    id: 'one',
    serviceId: 'svc',
    runId: 'r',
    kind: 'snapshot',
    path: 'one.json',
    sha256: 'a'.repeat(64),
    bytes: 100,
    capturedAt: 0,
    collector: 'v1',
    masked: true,
    expiresAt: null,
};
const refs = [proof, { ...proof, id: 'two' }];
function action(id: string, patch: Partial<ActionSpec> = {}): ActionSpec {
    return {
        id,
        kind: 'click',
        name: id,
        role: 'button',
        context: 'header',
        disabled: false,
        ambiguous: false,
        sensitive: false,
        ...patch,
    };
}
function state(id: string, actions: readonly ActionSpec[], path: string[] = []): UIState {
    return {
        id,
        template: '/tasks',
        instances: ['/tasks'],
        evidenceIds: [id],
        path,
        observation: {
            url: scope.origin + '/tasks',
            title: 'Tasks',
            revision: id,
            actions,
            dialogs: [],
            headings: [],
            summary: '',
            stable: true,
            network: [],
        },
    };
}
function idOf(map: FeatureMap, actionId: string, stateId = 'one'): string {
    const id = map.featureId(stateId, actionId);
    if (id === null) throw new Error('Missing feature');
    return id;
}
function attempt(id: string, featureId: string, actionId = 'open'): Attempt {
    return {
        id,
        kind: 'explore',
        actionId,
        from: 'one',
        featureId,
        effect: 'ui',
        status: 'Observed',
        reason: null,
        startedAt: 1,
        evidenceIds: ['two'],
    };
}
function transition(item: Attempt, effect = 'Panel opened'): Transition {
    return {
        id: 't' + item.id,
        attemptId: item.id,
        from: 'one',
        to: 'two',
        actionId: item.actionId,
        effect,
        evidenceIds: ['one', 'two'],
    };
}
function setup() {
    const before = state('one', [
        action('open', { expanded: false }),
        action('save', { disabled: true }),
    ]);
    const after = state(
        'two',
        [action('open', { expanded: true }), action('save'), action('details')],
        ['open']
    );
    const map = new FeatureMap(scope);
    map.discover(before, refs, []);
    map.discover(after, refs, []);
    const id = idOf(map, 'open');
    const item = attempt('a', id);
    return { map, before, after, id, item, edge: transition(item) };
}

it('starts empty and identifies repeated UI, distinct contexts, and same-target links', () => {
    const map = new FeatureMap(scope);
    expect(map.snapshot()).toEqual({ features: [], relations: [], discoveries: [] });
    const link = { name: 'Documentation', role: 'link', href: scope.origin + '/docs' };
    const controls = [
        action('a', { name: 'Save', context: 'Document' }),
        action('b', { name: 'Save', context: 'Preferences' }),
        action('c', link),
        action('d', { ...link, context: 'footer' }),
    ];
    map.discover(state('one', controls), refs, []);
    map.discover(state('two', controls, ['c']), refs, []);
    expect(map.snapshot().features).toHaveLength(3);
    expect(map.snapshot().discoveries).toHaveLength(4);
    expect(idOf(map, 'a')).not.toBe(idOf(map, 'b'));
    expect(idOf(map, 'c')).toBe(idOf(map, 'd', 'two'));
    const alternate = new FeatureMap(scope);
    alternate.discover(state('one', controls.toReversed()), refs, []);
    expect(idOf(alternate, 'a')).toBe(idOf(map, 'a'));
    const another = new FeatureMap({ ...scope, role: 'member' });
    another.discover(state('one', controls), refs, []);
    expect(idOf(another, 'a')).not.toBe(idOf(map, 'a'));
});

it('keeps variants as actions, with observed paths, constraints and form inputs', () => {
    const map = new FeatureMap(scope);
    const context = 'section Account / form Update';
    const field = {
        role: 'textbox',
        name: 'Label',
        context,
        fieldType: 'text',
        constraints: ['required'],
    };
    const actions = [
        action('fill', { ...field, kind: 'fill' }),
        action('enter', { ...field, kind: 'press', key: 'Enter', submit: true }),
        action('save', { name: 'Save', submit: true, context }),
        action('option1', {
            name: 'Color',
            role: 'combobox',
            kind: 'select',
            option: 'Blue',
            context,
        }),
        action('option2', {
            name: 'Color',
            role: 'combobox',
            kind: 'select',
            option: 'Red',
            context,
        }),
        action('show', { name: 'Settings' }),
        action('hover', { name: 'Settings', kind: 'hover' }),
    ];
    const before = state('one', actions);
    const after = state('two', actions, ['fill']);
    map.discover(before, refs, []);
    map.discover(after, refs, []);
    const item = attempt('a', idOf(map, 'fill'), 'fill');
    map.record(item, transition(item, 'Input enabled'), before, after, refs);
    expect(map.snapshot().features).toHaveLength(2);
    expect(idOf(map, 'hover')).toBe(idOf(map, 'show'));
    expect(idOf(map, 'fill')).toBe(idOf(map, 'save'));
    const feature = map.snapshot().features.find((x) => x.id === item.featureId);
    expect(feature).toMatchObject({
        name: 'Save',
        levels: ['Discovered'],
        constraints: ['required'],
        inputs: ['Label · text', 'Color · Blue', 'Color · Red'],
        paths: [[], ['fill']],
    });
});

it('records AI descriptions as retractable hypotheses and rejects an unsupported verdict', () => {
    const map = new FeatureMap(scope);
    const before = state('one', [action('a'), action('b')]);
    map.discover(before, refs, []);
    const id = idOf(map, 'a');
    map.discover(before, refs, [
        {
            candidateId: 'a',
            name: 'Suggested',
            category: 'Finance',
            expectedEffect: 'Saved',
            mergeWith: idOf(map, 'b'),
        },
    ]);
    const [feature] = map.snapshot().features;
    expect(map.snapshot().features).toHaveLength(2);
    expect(feature).toMatchObject({
        levels: ['Discovered', 'Inferred'],
        verdict: 'UNCHECKED',
        aliases: ['Suggested'],
        expectedEffects: ['Saved'],
    });
    expect(() => {
        map.verify(id, { attemptId: 'a', ruleId: 'a', ruleVersion: 1, verdict: 'PASS' });
    }).toThrow();
    const hypothesis = feature?.claims.find((c) => c.level === 'Inferred');
    if (!hypothesis) throw new Error('Missing hypothesis');
    map.retract(id, hypothesis.id, 'Counterexample');
    expect(map.snapshot().features[0]).toMatchObject({
        levels: ['Discovered'],
        aliases: [],
        expectedEffects: [],
    });
    expect(map.snapshot().features[0]?.claims.at(-1)?.retracted).toBe('Counterexample');
});

it('does not infer relationships from controls being visible together', () => {
    const { map, before, after, id, item, edge } = setup();
    expect(map.snapshot().relations).toEqual([]);
    map.record(item, edge, before, after, refs);
    const details = idOf(map, 'details', 'two');
    const save = idOf(map, 'save');
    expect(map.snapshot().relations).toEqual(
        expect.arrayContaining([
            expect.objectContaining({ from: id, to: save, kind: 'ENABLES' }),
            expect.objectContaining({ from: id, to: details, kind: 'CONTAINS' }),
            expect.objectContaining({ from: id, to: details, kind: 'LEADS_TO' }),
        ])
    );
    expect(() => {
        map.link({ from: details, to: id, kind: 'CONTAINS', basis: 'cycle' });
    }).toThrow();
    expect(() => {
        map.link({ from: details, to: 'missing', kind: 'LEADS_TO', basis: 'unknown' });
    }).toThrow();
    map.link({ from: id, to: save, kind: 'ALTERNATIVE_TO', basis: 'test' });
    map.link({ from: save, to: id, kind: 'ALTERNATIVE_TO', basis: 'test' });
    expect(map.snapshot().relations.filter((r) => r.kind === 'ALTERNATIVE_TO')).toHaveLength(1);
});

it('records an action once, preserves conflicting outcomes and requires an independent replay', () => {
    const { map, before, after, id, item, edge } = setup();
    map.record(item, edge, before, after, refs);
    map.record(item, edge, before, after, refs);
    expect(() => {
        map.record(item, { ...edge, effect: 'changed' }, before, after, refs);
    }).toThrow();
    const feature = () => featureSchema.parse(map.snapshot().features.find((v) => v.id === id));
    expect(feature().levels).toEqual(['Discovered', 'Executed', 'Observed']);
    expect(feature().claims.filter((c) => c.level === 'Observed')).toHaveLength(1);
    const replay: Attempt = { ...item, id: 'b', kind: 'replay' };
    map.record(replay, transition(replay), before, after, refs);
    expect(feature().levels).toContain('Reproduced');
    expect(feature().verdict).toBe('UNCHECKED');
    const check = { attemptId: 'a', ruleId: 'panel', ruleVersion: 1, verdict: 'PASS' } as const;
    expect(() => {
        map.verify(id, { ...check, ruleVersion: 0 });
    }).toThrow();
    map.verify(id, check);
    map.verify(id, { ...check, attemptId: 'b', verdict: 'FAIL' });
    expect(feature().levels).toContain('Verified');
    expect(feature().checks).toHaveLength(2);
    expect(feature().verdict).toBe('FAIL');
});

it('distinguishes dispatch from observed effect, and isolates mutable callers', () => {
    const { map, before, after, id, item } = setup();
    map.record(item, transition(item, ''), before, after, refs);
    const first = map.snapshot();
    const active = first.features.find((x) => x.id === id);
    expect(active?.levels).toEqual(['Discovered', 'Executed']);
    expect(() => {
        map.verify(id, { attemptId: 'a', ruleId: 'panel', ruleVersion: 1, verdict: 'PASS' });
    }).toThrow();
    if (!active) throw new Error('Missing feature');
    Reflect.set(active.actionIds, 0, 'changed');
    Reflect.set(active.claims, 0, null);
    expect(map.snapshot().features[0]?.actionIds).toEqual(['open']);
    expect(map.snapshot().features[0]?.claims[0]?.origin).toBe('browser');
});

it('rejects missing, unmasked and foreign evidence and mismatched transition references', () => {
    const { map, before, after, item, edge } = setup();
    for (const change of [
        { missing: true },
        { masked: false },
        { serviceId: 'other' },
        { runId: 'other' },
        { id: 'other' },
    ])
        expect(() => {
            map.discover(before, [{ ...proof, ...change }], []);
        }).toThrow();
    expect(() => {
        map.record(item, edge, before, after, [proof]);
    }).toThrow();
    expect(() => {
        map.record(item, { ...edge, attemptId: 'other' }, before, after, refs);
    }).toThrow();
    expect(() => {
        map.record({ ...item, featureId: 'unknown' }, edge, before, after, refs);
    }).toThrow();
    expect(map.snapshot().relations).toEqual([]);
});

it('keeps scroll and dialog dismissal in the action history without inventing features', () => {
    const map = new FeatureMap(scope);
    const before = state('one', [
        action('close', { kind: 'press', role: 'dialog', key: 'Escape' }),
        action('scroll', { kind: 'scroll' }),
    ]);
    const after = state('two', []);
    map.discover(before, refs, []);
    map.discover(after, refs, []);
    expect(map.featureId('one', 'close')).toBeNull();
    const item = { ...attempt('a', 'unused', 'close'), featureId: null };
    map.record(item, transition(item, 'Dismissed'), before, after, refs);
    expect(map.snapshot().features).toHaveLength(0);
    const absent = { ...item, actionId: 'missing' };
    expect(() => {
        map.record(absent, transition(absent), before, after, refs);
    }).toThrow();
});

it('does not count a shared navigation link again on another page template', () => {
    const map = new FeatureMap(scope);
    const home = action('home', { role: 'link', href: scope.origin + '/', name: 'Home' });
    map.discover(state('one', [home]), refs, []);
    map.discover({ ...state('two', [home]), template: '/settings' }, refs, []);
    expect(map.snapshot().discoveries).toHaveLength(1);
    expect(map.snapshot().features[0]?.stateIds).toEqual(['one', 'two']);
});

it('lists a drawn shape only after its result was confirmed', () => {
    const map = new FeatureMap(scope);
    const visual = {
        surface: 'c_1',
        kind: 'shape',
        area: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
        point: { x: 0.2, y: 0.2 },
        tone: '#cc4444',
        view: { width: 1280, height: 720, scale: 1 },
    } as const;
    const drawn = action('shape', { role: 'graphic', context: 'canvas Plan', visual });
    const before = state('one', [drawn, action('open')]);
    const after = state('two', [drawn, action('open'), action('close')]);
    map.discover(before, refs, []);
    map.discover(after, refs, []);
    const id = idOf(map, 'shape');
    const names = () => map.snapshot().features.map(({ name }) => name);
    expect(names()).toEqual(['open', 'close']);
    expect(map.snapshot().discoveries.some(({ featureId }) => featureId === id)).toBe(false);
    const first = attempt('try-1', id, 'shape');
    map.record(first, transition(first, ''), before, after, refs);
    expect(names()).not.toContain('shape');
    const second = attempt('try-2', id, 'shape');
    map.record(second, transition(second), before, after, refs);
    expect(names()).not.toContain('shape');
    // Attempts cannot refer to something that is not in the list.
    expect(map.listedId(before.id, 'shape')).toBeNull();
    const bare = { ...attempt('try-3', id, 'shape'), featureId: null };
    map.record(bare, transition(bare), before, after, refs);
    map.confirmDrawn(['shape']);
    expect(map.listedId(before.id, 'shape')).toBe(id);
    map.confirmDrawn([]);
    expect(map.snapshot().features.find((f) => f.id === id)).toMatchObject({
        name: 'shape',
        category: '그림 조작',
        observedEffects: ['Panel opened'],
    });
    const restored = FeatureMap.restore(scope, structuredClone(map.memento()));
    restored.confirmDrawn(['shape']);
    expect(restored.snapshot()).toEqual(map.snapshot());
});
