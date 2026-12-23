import { expect, it } from 'vitest';
import { UNLIMITED, type ActionSpec, type Limits, type Scope, type UIState } from '@ade/contracts';
import { ExplorationAction, ExplorationRun, Service } from './index.js';

const limits: Limits = {
    maxActions: 2,
    maxAi: 1,
    maxDepth: 3,
    maxDurationMs: 10,
    stagnation: 2,
    workers: 1,
};
const expected = { runId: 'run', serviceId: 'svc', limits };

it('reserves the final action only once and allows rules to continue without AI', () => {
    const run = new ExplorationRun('run', 'svc', limits, 20);
    const initial = run.snapshot();
    expect(Object.isFrozen(initial.limits)).toBe(true);
    expect(run.reserve('ai', 21)).toBe(true);
    expect(run.reserve('ai', 21)).toBe(false);
    expect(run.limit(22)).toBeNull();
    expect(run.reserve('action', 22)).toBe(true);
    expect(run.reserve('action', 23)).toBe(true);
    expect(run.reserve('action', 23)).toBe(false);
    expect(run.limit(23)).toBe('ActionLimit');
    expect(run.snapshot()).toMatchObject({ aiCalls: 1, used: 2 });
    expect(initial.used).toBe(0);
});

it('enforces a deadline and counts only consecutive turns without discoveries', () => {
    const run = new ExplorationRun('run', 'svc', limits, 20);
    expect(() => run.reserve('action', 19)).toThrow();
    expect(() => {
        run.progress(-1);
    }).toThrow();
    expect(run.limit(30)).toBe('TimeLimit');
    expect(run.reserve('ai', 30)).toBe(false);
    const active = new ExplorationRun('run', 'svc', limits, 0);
    active.progress(0);
    active.progress(2);
    active.progress(0);
    expect(active.limit(3)).toBeNull();
    active.progress(0);
    expect(active.limit(4)).toBe('Stalled');
    expect(active.limit(4, true)).toBeNull();
    expect(active.limit(30, true)).toBe('TimeLimit');
});

it('goes on for any time without limits, but not without anything new', () => {
    const endless = { ...limits, maxActions: UNLIMITED, maxDurationMs: UNLIMITED };
    const run = new ExplorationRun('run', 'svc', endless, 0);
    const year = 365 * 24 * 60 * 60_000;
    expect(run.unlimited).toBe(true);
    expect(run.reserve('action', year)).toBe(true);
    expect(run.limit(year)).toBeNull();
    run.progress(0);
    run.progress(0);
    expect(run.limit(year, true)).toBeNull();
    expect(run.limit(year)).toBe('Stalled');
    // One remaining limit is enough to plan with.
    const timed = new ExplorationRun('run', 'svc', { ...endless, maxDurationMs: 10 }, 0);
    expect(timed.unlimited).toBe(false);
});

it('preserves budget and event sequence on restore, closes a run exactly once', () => {
    const run = new ExplorationRun('run', 'svc', limits, 0);
    expect(run.event('RunStarted').seq).toBe(1);
    run.reserve('action', 1);
    run.reserve('ai', 1);
    const restored = ExplorationRun.restore(run.snapshot(), expected);
    expect(restored.snapshot()).toEqual(run.snapshot());
    expect(restored.reserve('ai', 2)).toBe(false);
    expect(restored.event('ObservationRecorded').seq).toBe(2);
    expect(() => restored.event('RunFinished')).toThrow();
    restored.finish('Cancelled');
    expect(restored.event('RunFinished')).toMatchObject({ seq: 3, kind: 'RunFinished' });
    expect(restored.limit(10)).toBe('Cancelled');
    expect(restored.reserve('action', 2)).toBe(false);
    expect(() => restored.event('RunFinished')).toThrow();
    expect(() => {
        restored.progress(1);
    }).toThrow();
    expect(() => {
        restored.finish('Exhausted');
    }).toThrow();
    expect(() =>
        ExplorationRun.restore(restored.snapshot(), expected).event('RunFinished')
    ).toThrow();
});

it.each([
    { version: 2 },
    { seq: -1 },
    { aiCalls: 2 },
    { used: 9 },
    { used: 0.1 },
    { serviceId: 'other' },
    { runId: 'other' },
    { limits: { ...limits, maxActions: 3 } },
])('rejects an incompatible checkpoint %o', (change) => {
    const saved = new ExplorationRun('run', 'svc', limits, 0).snapshot();
    expect(() => ExplorationRun.restore({ ...saved, ...change }, expected)).toThrow();
});

const scope: Scope = {
    serviceId: 'svc',
    origin: 'https://example.com',
    environment: 'unknown',
    role: 'guest',
    isolated: false,
    allow: ['read'],
    ai: false,
    screenshots: false,
    policyVersion: 1,
};
it('matches a canonical origin and rejects credentials, lookalikes and non-HTTP URLs', () => {
    const service = new Service(scope);
    expect(service.contains('https://example.com/a')).toBe(true);
    for (const url of [
        'https://example.com.evil.test/',
        'https://example.com:444/',
        'https://alice@example.com/',
        '/test',
        'blob:https://example.com/id',
        'http://example.com/',
    ])
        expect(service.contains(url)).toBe(false);
    expect(() => new Service({ ...scope, origin: 'file:///etc' })).toThrow();
});

const action: ActionSpec = {
    id: 'a',
    kind: 'click',
    name: 'Show',
    role: 'button',
    context: 'Panel',
    disabled: false,
    ambiguous: false,
    sensitive: false,
};
function current(...actions: ActionSpec[]): UIState {
    return {
        id: 's',
        path: [],
        template: '/',
        instances: [],
        evidenceIds: ['e'],
        observation: {
            actions,
            revision: 'v',
            headings: [],
            title: '',
            summary: '',
            url: scope.origin,
            dialogs: [],
            stable: true,
            network: [],
        },
    };
}
it('binds only a unique, unambiguous, active control', () => {
    expect(ExplorationAction.bind('a', current(action))).toEqual(action);
    for (const state of [
        current(),
        current(action, action),
        current({ ...action, disabled: true }),
        current({ ...action, ambiguous: true }),
    ])
        expect(() => ExplorationAction.bind('a', state)).toThrow();
});
