import { describe, expect, it } from 'vitest';
import type { FeatureRecord, ReportView, StopReason, UIState } from '@ade/contracts';
import { Baseline, Revisit } from './baseline.js';
import { compareRuns } from './comparison.js';

const origin = 'https://shop.test';
interface Sketch {
    readonly id: string;
    readonly name?: string;
    readonly context?: string;
    readonly constraints?: readonly string[];
    readonly href?: string;
    readonly on?: readonly string[];
}
type Use = readonly [feature: string, from: string, to: string, partition?: 'empty'];

function feature({ id, name = id, context = 'main', constraints = [], on = ['/'] }: Sketch) {
    return {
        id,
        name,
        description: name,
        category: 'test',
        context,
        aliases: [],
        actionIds: ['do-' + id],
        stateIds: on,
        levels: ['Discovered'],
        confidence: 1,
        verdict: 'UNCHECKED',
        preconditions: [],
        inputs: [],
        constraints,
        expectedEffects: [],
        observedEffects: [],
        sideEffects: [],
        evidenceIds: [],
        claims: [],
        paths: [],
        checks: [],
    } satisfies FeatureRecord;
}
function state(id: string, sketches: readonly Sketch[]): UIState {
    const shown = sketches.filter(({ on = ['/'] }) => on.includes(id));
    return {
        id,
        template: id,
        instances: [id],
        evidenceIds: [],
        path: [],
        observation: {
            url: origin + id,
            title: id,
            revision: 'rev',
            dialogs: [],
            headings: [],
            summary: '',
            stable: true,
            network: [],
            actions: shown.map(({ id: own, context = 'main', href }) => ({
                id: 'do-' + own,
                kind: 'click',
                name: own,
                role: 'link',
                context,
                disabled: false,
                ambiguous: false,
                sensitive: false,
                ...(href === undefined ? {} : { href }),
            })),
        },
    };
}
function view(
    runId: string,
    sketches: readonly Sketch[],
    uses: readonly Use[] = [],
    stopReason: StopReason = 'Exhausted'
): ReportView {
    const pages = new Set([
        '/',
        ...sketches.flatMap(({ on = [] }) => on),
        ...uses.flatMap(([, from, to]) => [from, to]),
    ]);
    const limits = { maxActions: 9, maxDepth: 9, maxAi: 0, maxDurationMs: 9, stagnation: 9 };
    const counters = { used: 0, aiCalls: 0, stagnant: 0, seq: 1, startedAt: 1 };
    return {
        schemaVersion: 2,
        revision: 1,
        serviceId: 'svc',
        runId,
        scope: {
            serviceId: 'svc',
            origin,
            environment: 'sandbox',
            role: 'guest',
            isolated: false,
            allow: ['read'],
            ai: false,
            screenshots: false,
            policyVersion: 2,
        },
        url: origin + '/',
        profile: 'test',
        strategy: 'mixed',
        run: {
            version: 1,
            runId,
            serviceId: 'svc',
            ...counters,
            limits: { ...limits, workers: 1 },
            stopReason,
        },
        durationMs: 1,
        partial: false,
        diagnostics: [],
        features: sketches.map((sketch) => feature(sketch)),
        relations: [],
        states: [...pages].map((id) => state(id, sketches)),
        transitions: uses.map(([id, from, to], index) => ({
            id: 't' + String(index),
            from,
            to,
            attemptId: 'a' + String(index),
            actionId: 'do-' + id,
            effect: '',
            evidenceIds: [],
        })),
        attempts: uses.map(([id, from, , partition], index) => ({
            id: 'a' + String(index),
            kind: 'explore',
            actionId: 'do-' + id,
            from,
            featureId: id,
            effect: 'read',
            status: 'Observed',
            reason: null,
            startedAt: 1,
            evidenceIds: [],
            input: { partition: partition ?? 'valid', value: '' },
        })),
        evidence: [],
        scenarios: [],
        pending: [],
        discoveries: [],
    };
}
function only(before: ReportView, after: ReportView) {
    const { items } = compareRuns(before, after);
    expect(items).toHaveLength(1);
    return items[0]!;
}

describe('the behaviour of a feature', () => {
    const open = [{ id: 'open' }];
    it('changes when the same screen leads somewhere else', () => {
        const item = only(
            view('a', open, [['open', '/', '/old']]),
            view('b', open, [['open', '/', '/new']])
        );
        expect(item.status).toBe('Modified');
        expect(item.aspects).toEqual([
            { kind: 'outcome', before: ['/ → /old'], after: ['/ → /new'] },
        ]);
    });
    it('is the same while one common result was seen', () => {
        const before = view('a', open, [
            ['open', '/', '/empty'],
            ['open', '/', '/list'],
        ]);
        expect(only(before, view('b', open, [['open', '/', '/list']])).status).toBe('Unchanged');
    });
    it('stays undecided without a use on the same screen or with a valid input', () => {
        const before = view('a', open, [['open', '/', '/list']]);
        const elsewhere = view('b', open, [['open', '/help', '/other']]);
        const refused = view('c', open, [['open', '/', '/other', 'empty']]);
        for (const after of [elsewhere, refused])
            expect(only(before, after)).toMatchObject({
                status: 'Unconfirmed',
                reasons: ['behavior-not-observed'],
            });
    });
});
describe('the description of a feature', () => {
    it('shows a new limit of an input', () => {
        const before = view('a', [{ id: 'amount', constraints: ['max 10', 'required'] }]);
        const after = view('b', [{ id: 'amount', constraints: ['max 5', 'required'] }]);
        const item = only(before, after);
        expect(item.status).toBe('Modified');
        expect(item.aspects).toEqual([
            { kind: 'constraints', before: ['max 10'], after: ['max 5'] },
        ]);
    });
    it('recognises a renamed link by its address, unless several fit', () => {
        const before = view('a', [{ id: 'old', href: '/orders' }]);
        const renamed = { id: 'new', href: '/orders' };
        expect(only(before, view('b', [renamed]))).toMatchObject({
            status: 'Modified',
            featureId: 'new',
            baseFeatureId: 'old',
            aspects: [{ kind: 'name', before: ['old'], after: ['new'] }],
        });
        const twice = compareRuns(before, view('c', [renamed, { ...renamed, id: 'other' }]));
        expect(twice.items.map(({ status }) => status)).toEqual(['Added', 'Added', 'NotObserved']);
    });
});
describe('a missing feature', () => {
    const sketch = [{ id: 'export', on: ['/reports'] }];
    it('is explained by what the other run did', () => {
        const full = view('a', sketch);
        expect(only(full, view('b', [], [], 'ActionLimit')).reasons).toEqual([
            'page-not-visited',
            'stopped-early',
        ]);
        const visited = { ...view('c', []), states: full.states };
        expect(only(full, visited)).toMatchObject({
            status: 'NotObserved',
            reasons: ['page-visited'],
        });
        expect(only(view('d', []), full)).toMatchObject({
            status: 'Added',
            reasons: ['page-new'],
        });
    });
});
describe('an incremental run', () => {
    const amount = { id: 'amount', constraints: ['max 10'] };
    const known = [amount, ...Array.from({ length: 40 }, (_, i) => ({ id: 'f' + String(i) }))];
    const base = view(
        'base',
        known,
        known.map(({ id }) => [id, '/', '/'] as const)
    );
    const occasions = known.map(({ id }) => ({
        featureId: id,
        context: 'main',
        role: 'guest',
        template: '/',
    }));
    const visit = (constraints: readonly string[]) => {
        const revisit = new Revisit(new Baseline(base), 'run');
        const controls = known.map(({ id }) => ({
            featureId: id,
            context: 'main',
            constraints: id === 'amount' ? constraints : [],
        }));
        revisit.visit(state('/', known), 'guest', controls);
        return occasions.filter((occasion) => revisit.postpones(occasion)).length;
    };
    it('leaves most of an unchanged screen for later', () => {
        const share = visit(['max 10']) / known.length;
        expect(share).toBeGreaterThan(0.6);
        expect(share).toBeLessThan(1);
    });
    it('uses everything on a screen that declares a new limit', () => {
        expect(visit(['max 5'])).toBe(0);
    });
});
