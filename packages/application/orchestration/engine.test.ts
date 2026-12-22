import { describe, it, expect, vi } from 'vitest';
import type { Scope, Observation, UIState, Attempt, ActionSpec } from '@ade/contracts';
import {
    BreadthFirstStrategy,
    DepthFirstStrategy,
    profiles,
    ExecutionPolicy,
} from '@ade/exploration';
import { StateIndex, difference, templateOf } from './state.js';
import { CommandExecutor } from './command.js';
import { TaskScheduler } from './scheduler.js';
import { WriteLog } from './write-log.js';

const scope: Scope = {
    origin: 'https://store.test',
    role: 'guest',
    serviceId: 'svc',
    environment: 'unknown',
    isolated: false,
    ai: false,
    screenshots: false,
    policyVersion: 1,
    allow: ['ui', 'read'],
};
const action: ActionSpec = {
    id: 'open',
    name: 'Open details',
    role: 'button',
    kind: 'click',
    disabled: false,
    sensitive: false,
    ambiguous: false,
    context: 'main',
};
const o: Observation = {
    revision: 'r',
    url: scope.origin + '/products/31',
    actions: [action],
    stable: true,
    dialogs: [],
    title: '',
    headings: [],
    summary: '',
    network: [],
};
const state: UIState = {
    id: 's1',
    path: [],
    instances: [o.url],
    observation: o,
    template: '/products/:id',
    evidenceIds: ['e'],
};
function page(id: string, ...names: string[]): UIState {
    const actions = names.map((name) => ({ ...action, id: name }));
    return { ...state, id, observation: { ...o, actions } };
}
describe('state and task selection', () => {
    it('compares canonical actions and joins page instances without collapsing a changed condition', () => {
        const index = new StateIndex(scope);
        const other = {
            ...o,
            url: scope.origin + '/products/42',
            summary: '12:30',
            revision: 'r2',
        };
        expect(index.identify(other)).toBe(index.identify(o));
        index.capture(o, [], ['e']);
        index.capture(other, ['next'], ['e2']);
        expect(index.all()[0]?.instances).toEqual([o.url, other.url]);
        expect(() => templateOf('/bad')).toThrow();
    });
    it('keeps the evidence of the first visit when a shorter path is found', () => {
        const index = new StateIndex(scope);
        const { id } = index.capture(o, ['a', 'b'], ['e1']);
        index.capture(o, ['c'], ['e2']);
        expect(index.get(id)).toMatchObject({ path: ['c'], evidenceIds: ['e1'] });
        index.capture(o, ['a', 'b', 'c'], ['e3']);
        expect(index.get(id)).toMatchObject({ path: ['c'], evidenceIds: ['e1'] });
    });
    it('distinguishes role, modal, availability and hash routing', () => {
        const index = new StateIndex(scope);
        const changed = { ...o, actions: [{ ...action, disabled: true }] };
        for (const input of [
            changed,
            { ...o, dialogs: ['profile'] },
            { ...o, url: o.url + '#/info' },
        ])
            expect(index.identify(o)).not.toBe(index.identify(input));
        expect(index.identify(o)).not.toBe(
            new StateIndex({ ...scope, role: 'member' }).identify(o)
        );
        expect(difference(o, changed)).toContain('− Open details');
        expect(templateOf(scope.origin + '/2024')).toBe('/2024');
    });
    it('keeps the profile ceilings and stable strategy tie breaks', () => {
        expect(profiles.deep).toMatchObject({
            maxActions: 15_000,
            maxAi: 1500,
            maxDepth: 50,
            maxDurationMs: 14_400_000,
            stagnation: 500,
            workers: 3,
        });
        const items = [
            { seq: 3, depth: 1, score: 2 },
            { seq: 2, depth: 1, score: 2 },
            { seq: 1, depth: 3, score: 2 },
        ];
        expect(new BreadthFirstStrategy().select(items)).toBe(items[1]);
        expect(new DepthFirstStrategy().select(items)).toBe(items[2]);
        expect(new DepthFirstStrategy().select<(typeof items)[number]>([])).toBeUndefined();
        expect(items[0]?.seq).toBe(3);
    });
    it('keeps another route fresh after a restoration failure', () => {
        const scheduler = new TaskScheduler(new ExecutionPolicy(scope), 'bfs', 4);
        scheduler.offer(state, [], []);
        scheduler.offer({ ...state, id: 's2' }, [], []);
        const first = scheduler.next('s1');
        expect(first?.stateId).toBe('s1');
        scheduler.hold({ stateId: 's1', actionId: action.id, reason: 'restore-unavailable' });
        expect(scheduler.hasFreshWork()).toBe(true);
        const second = scheduler.next('s2');
        if (!second) throw new Error('Lost alternate route');
        scheduler.completed(second);
        expect(scheduler.hasFreshWork()).toBe(false);
    });
    it('deduplicates proposals per state and parks policy decisions before priority assignment', () => {
        const scheduler = new TaskScheduler(new ExecutionPolicy(scope), 'mixed', 2);
        const other = { ...action, id: 'tab', role: 'tab' };
        const s = {
            ...state,
            observation: {
                ...o,
                actions: [action, other, { ...action, id: 'blocked', name: 'Delete' }],
            },
        };
        scheduler.offer(s, [], ['blocked', 'tab']);
        scheduler.offer(s, [], []);
        expect(scheduler.next('s1')?.actionId).toBe('tab');
        expect(scheduler.next('s1')?.actionId).toBe('open');
        expect(scheduler.next('s1')).toBeUndefined();
        expect(scheduler.pending()).toEqual([
            { actionId: 'blocked', stateId: 's1', reason: 'isolation-required' },
        ]);
    });
    it('finishes the open page first and leaves the pages of other workers to them', () => {
        const scheduler = new TaskScheduler(new ExecutionPolicy(scope), 'dfs', 9);
        const step = { actionId: 'x', effect: 'read', from: 's1', to: 's2' } as const;
        scheduler.offer(page('s1', 'open', 'near'), [], []);
        scheduler.offer(page('s2', 'deep', 'last'), [step], []);
        const select = (current: string) =>
            scheduler.next({ current, crowded: ({ stateId }) => stateId === 's2' })?.actionId;
        expect(select('s1')).toBe('open');
        expect(select('elsewhere')).toBe('near');
        // Nothing is left apart from the crowded page, and helping there beats standing still.
        expect(select('s1')).toBe('deep');
        expect(scheduler.next()?.actionId).toBe('last');
    });
    it('does not try a control elsewhere while another worker is trying it', () => {
        const scheduler = new TaskScheduler(new ExecutionPolicy(scope), 'dfs', 9);
        scheduler.offer(state, [], []);
        scheduler.offer({ ...state, id: 's2' }, [], []);
        const first = scheduler.next('s1');
        expect(first?.stateId).toBe('s1');
        expect(scheduler.next()).toBeUndefined();
        scheduler.settle(first?.key ?? '', 'held', 'restore-unavailable');
        const second = scheduler.next();
        expect(second?.stateId).toBe('s2');
        scheduler.offer({ ...state, id: 's3' }, [], []);
        if (second) scheduler.completed(second);
        // A known control is repeated on another screen once no new one is being tried.
        expect(scheduler.next()?.stateId).toBe('s3');
    });
    it('returns finished work only when the page behind it was closed', () => {
        const scheduler = new TaskScheduler(new ExecutionPolicy(scope), 'bfs', 4);
        const entry = { stateId: 's1', actionId: action.id };
        const visit = (reason: string) => {
            const task = scheduler.next();
            if (task) scheduler.completed(task);
            scheduler.hold({ ...entry, reason });
            return scheduler.release([entry]);
        };
        scheduler.offer(state, [], []);
        expect(visit('forbidden')).toBe(1);
        expect(scheduler.hasFreshWork()).toBe(true);
        expect(visit('login-required')).toBe(0);
        expect(scheduler.next()).toBeUndefined();
    });
    it('keeps a control that a live check released, although its stored screen still disables it', () => {
        const policy = new ExecutionPolicy(scope);
        const scheduler = new TaskScheduler(policy, 'bfs', 4);
        const closed = { ...action, disabled: true };
        const s = { ...state, observation: { ...o, actions: [closed] } };
        const reasons = () => scheduler.pending().map(({ reason }) => reason);
        scheduler.offer(s, [], []);
        expect(reasons()).toEqual(['disabled']);
        expect(scheduler.release([{ stateId: 's1', actionId: action.id }])).toBe(1);
        scheduler.adopt(policy, () => s);
        expect(reasons()).toEqual(['queued']);
        const restored = new TaskScheduler(policy, 'bfs', 4);
        restored.restore(scheduler.memento());
        restored.follow(policy);
        expect(restored.pending()).toEqual(scheduler.pending());
    });
});
describe('write log', () => {
    const attempt: Attempt = {
        id: 'a1',
        kind: 'explore',
        actionId: 'save',
        from: 's1',
        featureId: null,
        effect: 'create',
        status: 'Dispatching',
        reason: null,
        startedAt: 0,
        evidenceIds: [],
        marker: 'ade-1',
    };
    it('frees the marker of a creation that was never sent', () => {
        const log = new WriteLog('run-1');
        log.intend(attempt);
        expect([log.sent('save'), log.spent('ade-1')]).toEqual([true, true]);
        log.withdraw(attempt);
        expect([log.sent('save'), log.spent('ade-1')]).toEqual([false, false]);
    });
    it.each(['update', 'delete'] as const)(
        'keeps the marker of an existing record when its %s was refused',
        (effect) => {
            const log = new WriteLog('run-1');
            log.intend(attempt);
            const change = { ...attempt, id: 'a2', actionId: 'change', effect };
            log.intend(change);
            log.withdraw(change);
            expect([log.sent('change'), log.spent('ade-1')]).toEqual([false, true]);
        }
    );
});
function decide(a: Partial<ActionSpec>, s: Partial<Scope> = {}) {
    const candidate = { ...action, ...a };
    return new ExecutionPolicy({ ...scope, ...s }).evaluate(candidate, {
        ...o,
        actions: [candidate],
    }).kind;
}
describe('dispatch guard', () => {
    it('requires sandbox isolation and per-effect permission, even with a matching name', () => {
        const changes = { name: '삭제' };
        const permission = { allow: ['delete'] as const, isolated: true };
        for (const environment of ['unknown', 'production', 'staging'] as const)
            expect(decide(changes, { ...permission, environment })).toBe('Ask');
        expect(decide(changes, { ...permission, environment: 'sandbox' })).toBe('Allow');
        for (const a of [
            { sensitive: true },
            { ambiguous: true },
            { name: 'Invite' },
            { href: 'https://other.test' },
            { href: '/delete/2' },
        ])
            expect(decide(a)).toBe('Deny');
        expect(decide({ submit: true })).toBe('Ask');
        expect(decide({ name: 'Save' })).toBe('Ask');
        expect(decide({ kind: 'fill' })).toBe('Ask');
    });
    it('does not replay a form submit through Enter', () => {
        const press = { ...action, kind: 'press', key: 'Enter', submit: true } as const;
        const submit = { ...action, id: 'button', name: 'Create item', submit: true };
        const policy = new ExecutionPolicy({
            ...scope,
            isolated: true,
            environment: 'sandbox',
            allow: ['create', 'update'],
        });
        const form = { ...o, actions: [press, submit] };
        expect(policy.evaluate(press, form)).toMatchObject({
            kind: 'Deny',
            reason: 'explicit-submit-present',
        });
        expect(policy.evaluate(submit, form)).toEqual({ kind: 'Allow', effect: 'create' });
    });
    it('never dispatches a permit twice or a stale or changed attempt', async () => {
        const dispatch = vi.fn().mockRejectedValue(new Error('no response'));
        const executor = new CommandExecutor(
            { dispatch },
            { now: () => 20_000 },
            new ExecutionPolicy(scope)
        );
        const attempt: Attempt = {
            id: 'a',
            kind: 'explore',
            actionId: action.id,
            from: state.id,
            effect: 'ui',
            featureId: 'f',
            status: 'Dispatching',
            startedAt: 19_000,
            reason: null,
            evidenceIds: [],
        };
        await expect(executor.dispatchOnce(attempt, state, action)).resolves.toMatchObject({
            status: 'unknown',
        });
        for (const a of [
            attempt,
            { ...attempt, id: 'b', startedAt: 0 },
            { ...attempt, id: 'c', from: 's2' },
        ])
            await expect(executor.dispatchOnce(a, state, action)).resolves.toMatchObject({
                status: 'rejected',
            });
        expect(dispatch).toHaveBeenCalledTimes(1);
    });
});
