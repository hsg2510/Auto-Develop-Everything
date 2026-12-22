import { describe, expect, it } from 'vitest';
import {
    featureSchema,
    type ActionSpec,
    type Attempt,
    type Evidence,
    type Proposal,
    type Scope,
    type UIState,
} from '@ade/contracts';
import { FeatureMap, type FeatureMapMemento } from './index.js';

const scope: Scope = {
    serviceId: 'svc',
    origin: 'https://app.test',
    environment: 'sandbox',
    role: 'guest',
    isolated: true,
    allow: ['read', 'ui'],
    ai: true,
    screenshots: false,
    policyVersion: 2,
};
const stateIds = ['s1', 's2', 's3', 's4'];
const evidence = stateIds.map(
    (id): Evidence => ({
        id,
        serviceId: 'svc',
        runId: 'r',
        kind: 'snapshot',
        path: id + '.json',
        sha256: 'a'.repeat(64),
        bytes: 1,
        capturedAt: 0,
        collector: 'v1',
        masked: true,
        expiresAt: null,
    })
);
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
function state(id: string, actions: readonly ActionSpec[], patch: Partial<UIState> = {}): UIState {
    return {
        id,
        template: '/tasks',
        instances: [],
        evidenceIds: [id],
        path: id === 's1' ? [] : ['open'],
        observation: {
            url: scope.origin + '/tasks',
            title: '',
            revision: id,
            actions,
            dialogs: id === 's2' ? ['새 작업'] : [],
            headings: [],
            summary: '',
            stable: true,
            network: [],
        },
        ...patch,
    };
}
const form = { context: 'dialog 새 작업 / form 작업' };
const fields = [
    action('title', { ...form, kind: 'fill', role: 'textbox', constraints: ['required'] }),
    action('save', { ...form, submit: true }),
];
const s1 = state('s1', [
    action('open', { expanded: false }),
    action('export', { disabled: true }),
    action('scroll', { kind: 'scroll' }),
]);
const s2 = state('s2', [action('open', { expanded: true }), ...fields]);
const s3 = state('s3', [
    action('open', { expanded: false }),
    action('export'),
    action('del1', { name: '삭제', context: 'row 여름' }),
    action('del2', { name: '삭제', context: 'row 겨울' }),
]);
const s4 = state('s4', [action('admin'), ...s3.observation.actions], { role: 'member' });

type Operation = (map: FeatureMap) => unknown;
function idOf(map: FeatureMap, stateId: string, actionId: string): string {
    return map.featureId(stateId, actionId) ?? 'unknown';
}
function discover(item: UIState, proposals: readonly Proposal[] = []): Operation {
    return (map) => {
        map.discover(item, evidence, proposals);
    };
}
function propose(candidateId: string, patch: Partial<Proposal> = {}): Proposal {
    return {
        candidateId,
        name: '제안 ' + candidateId,
        category: '관리',
        expectedEffect: '목록 변경',
        mergeWith: null,
        ...patch,
    };
}
function perform(
    id: string,
    actionId: string,
    [before, after]: readonly [UIState, UIState],
    patch: Partial<Attempt & { change: string }> = {}
): Operation {
    const { change = '화면 변경', ...attempt } = patch;
    return (map) => {
        const item: Attempt = {
            id,
            kind: 'explore',
            actionId,
            from: before.id,
            featureId: map.featureId(before.id, actionId),
            effect: 'ui',
            status: 'Observed',
            reason: null,
            startedAt: 1,
            evidenceIds: [after.id],
            ...attempt,
        };
        const edge = {
            id: 't' + id,
            attemptId: id,
            actionId,
            from: before.id,
            to: after.id,
            effect: change,
            evidenceIds: [before.id, after.id],
        };
        map.record(item, edge, before, after, evidence);
    };
}
const rule = { ruleId: 'dialog', ruleVersion: 1 };
const operations: readonly Operation[] = [
    (map) => map.featureId('s1', 'open'),
    discover(s1, [propose('open'), propose('missing')]),
    // Not reachable yet: the target state is unknown to the map.
    perform('early', 'open', [s1, s2]),
    discover(s2, [propose('save', { mergeWith: 'f_unknown' }), propose('title')]),
    perform('a1', 'open', [s1, s2]),
    perform('a1', 'open', [s1, s2]),
    perform('a1', 'open', [s1, s2], { change: '다른 결과' }),
    perform('a2', 'open', [s1, s2], { kind: 'replay' }),
    perform('scroll', 'scroll', [s1, s1]),
    perform('fill', 'title', [s2, s2], { effect: 'input' }),
    (map) => {
        map.verify(idOf(map, 's1', 'open'), { ...rule, attemptId: 'a1', verdict: 'PASS' });
    },
    discover(s3, [propose('del1', { mergeWith: null, category: ' ' })]),
    perform('a3', 'save', [s2, s3], { effect: 'create' }),
    perform('a7', 'open', [s1, s3]),
    (map) => {
        const claims = map.snapshot().features.flatMap((f) => f.claims.map((c) => [f.id, c.id]));
        const [, claim = ['unknown', 'unknown']] = claims;
        map.retract(claim[0] ?? '', claim[1] ?? '', '반례 확인');
    },
    discover(s4, [propose('admin')]),
    discover(s3, [propose('del2', { name: '행 삭제' })]),
    perform('a4', 'del2', [s4, s3], { effect: 'delete', role: 'member', change: '' }),
    perform('a5', 'del1', [s3, s1], { effect: 'delete' }),
    perform('a6', 'del1', [s3, s1], { effect: 'delete', kind: 'replay' }),
    (map) => {
        map.verify(idOf(map, 's1', 'open'), { ...rule, attemptId: 'a2', verdict: 'FAIL' });
    },
    (map) => {
        const [from, to] = [idOf(map, 's2', 'save'), idOf(map, 's1', 'open')];
        map.link({ from, to, kind: 'CONFLICTS_WITH', basis: '시험' });
    },
    // The hierarchy index must survive, otherwise this cycle would be accepted.
    (map) => {
        const [from, to] = [idOf(map, 's2', 'save'), idOf(map, 's1', 'open')];
        map.link({ from, to, kind: 'CONTAINS', basis: '순환' });
    },
    (map) => {
        const foreign = evidence.map((item) => ({ ...item, runId: 'other' }));
        map.discover(s1, foreign, []);
    },
    perform('a3', 'save', [s2, s3], { effect: 'update' }),
];
// Failures are part of the behaviour, so their messages are compared as well.
function run(map: FeatureMap, items: readonly Operation[]): readonly unknown[] {
    return items.map((operation) => {
        try {
            return { result: operation(map) };
        } catch (error) {
            return { error: error instanceof Error ? error.message : error };
        }
    });
}
function reload(map: FeatureMap): FeatureMap {
    const text = JSON.stringify(map.memento());
    return FeatureMap.restore(scope, JSON.parse(text));
}
function complete(): FeatureMap {
    const map = new FeatureMap(scope);
    run(map, operations);
    return map;
}

describe('restoring a feature map', () => {
    it('exercises every kind of state that a memento carries', () => {
        const map = new FeatureMap(scope);
        const errors = run(map, operations).filter((r) => JSON.stringify(r).includes('error'));
        expect(errors).toEqual([
            { error: 'Inconsistent transition' },
            { error: 'Conflicting attempt' },
            { error: 'Circular feature hierarchy' },
            { error: 'Foreign or missing evidence' },
            { error: 'Conflicting attempt' },
        ]);
        const { features, relations } = map.snapshot();
        const levels = new Set(features.flatMap((f) => f.levels));
        expect([...levels].toSorted()).toEqual([
            'Discovered',
            'Executed',
            'Inferred',
            'Observed',
            'Reproduced',
            'Verified',
        ]);
        expect(features.some((f) => f.claims.some((c) => c.retracted !== undefined))).toBe(true);
        expect(new Set(relations.map((r) => r.kind))).toEqual(
            new Set(['LEADS_TO', 'ENABLES', 'CONTAINS', 'CONFLICTS_WITH'])
        );
        const memento = map.memento();
        for (const key of Object.keys(memento) as (keyof FeatureMapMemento)[])
            expect(memento[key], key).not.toEqual([]);
        const [sample] = memento.features;
        // The name is part of the identity, so only hypotheses add aliases to a report today.
        const keys = Object.keys(sample ?? {}).filter((key) => key !== 'aliases');
        for (const key of keys)
            expect(
                memento.features.some((f) => JSON.stringify(Reflect.get(f, key)) !== '[]'),
                key
            ).toBe(true);
    });
    it.each([...operations.keys(), operations.length])(
        'continues identically after %i operations',
        (count) => {
            const original = new FeatureMap(scope);
            run(original, operations.slice(0, count));
            const restored = reload(original);
            expect(restored.snapshot()).toEqual(original.snapshot());
            const rest = operations.slice(count);
            expect(run(restored, rest)).toEqual(run(original, rest));
            expect(restored.snapshot()).toEqual(original.snapshot());
            expect(restored.memento()).toEqual(original.memento());
            for (const id of stateIds)
                for (const item of s4.observation.actions)
                    expect(restored.featureId(id, item.id)).toBe(original.featureId(id, item.id));
        }
    );
    it('survives a restart after every single operation', () => {
        let map = new FeatureMap(scope);
        for (const operation of operations) {
            run(map, [operation]);
            map = reload(map);
        }
        expect(map.snapshot()).toEqual(complete().snapshot());
        for (const feature of map.snapshot().features) featureSchema.parse(feature);
    });
    it('shares no state with the memento or with the original map', () => {
        const map = complete();
        const memento = map.memento();
        const expected = map.snapshot();
        const restored = FeatureMap.restore(scope, memento);
        run(restored, [discover(state('s1', [action('extra')]))]);
        expect(map.snapshot()).toEqual(expected);
        const [first] = memento.features;
        if (!first) throw new Error('Missing feature');
        Reflect.set(first.actionIds, 0, 'changed');
        Reflect.set(first.claims, 0, null);
        expect(map.snapshot()).toEqual(expected);
    });
});

type Item = Record<string, unknown>;
interface Draft {
    version: number;
    runId: string | null;
    extra?: boolean;
    attempts?: Item[];
    features: (Item & { claims: Item[]; proposals: Item[] })[];
    discoveries: Item[];
    bindings: { stateId: string; actions: Item[] }[];
    relations: Item[];
}
function draft(): Draft {
    const text = JSON.stringify(complete().memento());
    return JSON.parse(text) as Draft;
}
function first<T>(items: readonly T[] | undefined): T {
    const item = items?.[0];
    if (item === undefined) throw new Error('Missing item');
    return item;
}
describe('rejecting an unusable memento', () => {
    const cases: Record<string, (saved: Draft) => void> = {
        'a later version': (m) => (m.version = 2),
        'an unknown field': (m) => (m.extra = true),
        'a missing part': (m) => delete m.attempts,
        'a run without observations': (m) => (m.runId = null),
        'a changed identity': (m) => (first(m.features)['digest'] = 'b'.repeat(64)),
        'a changed origin': (m) => (first(m.features)['origin'] = 'b'.repeat(64)),
        'a repeated feature': (m) => m.features.push(first(m.features)),
        'an unknown feature field': (m) => (first(m.features)['levels'] = []),
        'a renumbered claim': (m) => first(m.features).claims.splice(1, 1),
        'a feature nobody discovered': (m) => (first(m.features).claims = []),
        'a hypothesis without its claim': (m) => {
            for (const feature of m.features) feature.proposals = [];
        },
        'a check without an observation': (m) => (first(m.features)['observations'] = []),
        'an observation without an attempt': (m) => (m.attempts = []),
        'a form input that is no action': (m) => (first(m.features)['preparatoryIds'] = ['other']),
        'a repeated attempt': (m) => m.attempts?.push(first(m.attempts)),
        'a renumbered discovery': (m) => m.discoveries.shift(),
        'a binding to an unknown feature': (m) =>
            (first(first(m.bindings).actions)['featureId'] = 'f_other'),
        'a repeated state': (m) => m.bindings.push(first(m.bindings)),
        'a relation to an unknown feature': (m) => (first(m.relations)['to'] = 'f_other'),
        'a circular hierarchy': (m) => {
            const { from, to } = first(m.relations.filter((r) => r['kind'] === 'CONTAINS'));
            m.relations.push({ from: to, to: from, kind: 'CONTAINS', basis: 'x' });
        },
    };
    it.each(Object.entries(cases))('%s', (_name, change) => {
        const saved = draft();
        expect(() => FeatureMap.restore(scope, saved)).not.toThrow();
        change(saved);
        expect(() => FeatureMap.restore(scope, saved)).toThrow();
    });
    it('of another service, environment or role', () => {
        const saved = complete().memento();
        for (const change of [
            { serviceId: 'other' },
            { environment: 'staging' },
            { role: 'admin' },
        ] as const)
            expect(() => FeatureMap.restore({ ...scope, ...change }, saved)).toThrow(
                'different scope'
            );
        // Permissions change during a run and do not affect feature identity.
        expect(() => FeatureMap.restore({ ...scope, allow: ['create'] }, saved)).not.toThrow();
        for (const value of [null, '', [], {}])
            expect(() => FeatureMap.restore(scope, value)).toThrow();
    });
});
