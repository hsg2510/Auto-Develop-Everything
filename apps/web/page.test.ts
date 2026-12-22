import { describe, expect, it } from 'vitest';
import {
    reportSchema,
    runCardSchema,
    type ChangeItem,
    type ReportView,
    type RunCard,
    type UIState,
} from '@ade/contracts';
import { FrameReader } from './frames.js';
import { layoutPages, rolesOf } from './layout.js';
import { comparable, emptyDraft, findBase, toRequest } from './request.js';
import { links, parseRoute } from './route.js';
import { wordReasons, wordStatus } from './wording.js';

const origin = 'https://shop.test';
const limits = {
    maxActions: 10,
    maxDepth: 5,
    maxAi: 0,
    maxDurationMs: 1000,
    stagnation: 5,
    workers: 1,
};
function card(patch: Partial<RunCard> = {}): RunCard {
    return runCardSchema.parse({
        serviceId: 'svc',
        runId: 'run-1',
        revision: 1,
        url: origin + '/',
        origin,
        environment: 'sandbox',
        role: 'guest',
        status: 'Finished',
        active: false,
        stopReason: 'Exhausted',
        startedAt: 1,
        activeMs: 1,
        used: 1,
        aiCalls: 0,
        limits,
        features: 1,
        states: 1,
        openRequests: 0,
        baselineRunId: null,
        ...patch,
    });
}
function changeItem(patch: Pick<ChangeItem, 'status' | 'reasons'>): ChangeItem {
    return {
        featureId: 'feature-1',
        baseFeatureId: null,
        name: '검색',
        context: 'main',
        category: '탐색',
        pages: ['/'],
        aspects: [],
        roles: [],
        earlierRunId: null,
        ...patch,
    };
}
function state(id: string, template: string, path: readonly string[], role?: string): UIState {
    return {
        id,
        template,
        instances: [template],
        evidenceIds: [],
        path,
        ...(role === undefined ? {} : { role }),
        observation: {
            url: origin + template,
            title: template,
            revision: 'rev',
            actions: [],
            dialogs: [],
            headings: ['Page ' + template],
            summary: '',
            stable: true,
            network: [],
        },
    };
}
function view(
    states: readonly UIState[],
    ways: readonly (readonly [string, string])[]
): ReportView {
    return reportSchema.parse({
        schemaVersion: 2,
        revision: 1,
        serviceId: 'svc',
        runId: 'run-1',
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
        profile: 'deep',
        strategy: 'mixed',
        run: {
            version: 1,
            runId: 'run-1',
            serviceId: 'svc',
            seq: 1,
            used: 0,
            aiCalls: 0,
            stagnant: 0,
            limits,
            startedAt: 1,
            stopReason: null,
        },
        durationMs: 1,
        partial: true,
        diagnostics: [],
        features: [],
        relations: [],
        states,
        transitions: ways.map(([from, to], index) => ({
            id: 't' + String(index),
            from,
            to,
            attemptId: 'a' + String(index),
            actionId: 'x' + String(index),
            effect: '',
            evidenceIds: [],
        })),
        attempts: [],
        evidence: [],
        scenarios: [],
        pending: [],
        discoveries: [],
    });
}

describe('the event stream', () => {
    it('is read the same way however the network cuts it', () => {
        const text = 'id: 7\nevent: RunStarted\ndata: {"a": 1}\n\nevent: run\ndata: {}\n\nevent: e';
        const whole = new FrameReader().push(text);
        expect(whole).toEqual([
            { event: 'RunStarted', data: '{"a": 1}', id: 7 },
            { event: 'run', data: '{}', id: null },
        ]);
        const reader = new FrameReader();
        expect(text.split(/(?=.)/su).flatMap((letter) => reader.push(letter))).toEqual(whole);
    });
});
describe('the address', () => {
    it('names the same screen again', () => {
        expect(parseRoute(links.runs)).toEqual({ page: 'runs' });
        expect(parseRoute('')).toEqual({ page: 'runs' });
        expect(parseRoute(links.run('run-1'))).toEqual({ page: 'run', runId: 'run-1' });
        const both = { page: 'compare', serviceId: 'svc', head: 'b' };
        expect(parseRoute(links.compare('svc', 'b', 'a'))).toEqual({ ...both, base: 'a' });
        expect(parseRoute(links.compare('svc', 'b'))).toEqual({ ...both, base: undefined });
    });
});
describe('the page graph', () => {
    const states = [
        state('s0', '/', []),
        state('s1', '/items', ['x']),
        state('s2', '/items/:id', ['x', 'y']),
        state('s3', '/help', ['z']),
        state('s4', '/items', ['x', 'w']),
        state('m0', '/', [], 'member'),
        state('m1', '/desk', ['x'], 'member'),
    ];
    const map = view(states, [
        ['s0', 's1'],
        ['s0', 's1'],
        ['s1', 's2'],
        ['s2', 's0'],
        ['s0', 's3'],
        ['s3', 's1'],
        ['s1', 's4'],
        ['m0', 'm1'],
    ]);
    it('places every page of a role once, by its distance from the start', () => {
        const { pages, columns, rows } = layoutPages(map, 'guest');
        const spots = Object.fromEntries(pages.map((page) => [page.id, page]));
        expect(Object.keys(spots).toSorted()).toEqual(['/', '/help', '/items', '/items/:id']);
        expect(spots['/']).toMatchObject({ column: 0, parent: null, title: 'Page /' });
        expect(spots['/items']).toMatchObject({ column: 1, parent: '/' });
        expect(spots['/items']?.states).toHaveLength(2);
        expect(spots['/items/:id']).toMatchObject({ column: 2, parent: '/items' });
        expect([columns, rows]).toEqual([3, 2]);
        // Two pages never share a place.
        expect(
            new Set(pages.map(({ column, row }) => `${String(column)}/${String(row)}`)).size
        ).toBe(4);
    });
    it('counts repeated ways and leaves out those that stay on a page', () => {
        const { links: ways } = layoutPages(map, 'guest');
        expect(ways).toContainEqual({ from: '/', to: '/items', uses: 2 });
        expect(ways.some(({ from, to }) => from === to)).toBe(false);
        expect(ways).toHaveLength(5);
    });
    it('keeps the roles apart', () => {
        expect(rolesOf(map)).toEqual(['guest', 'member']);
        expect(
            layoutPages(map, 'member')
                .pages.map(({ id }) => id)
                .toSorted()
        ).toEqual(['/', '/desk']);
        expect(layoutPages(map, 'nobody')).toMatchObject({ pages: [], columns: 0, rows: 0 });
    });
});
describe('the status of a run', () => {
    it('says when an answered run only waits to be continued', () => {
        const waiting = { status: 'Waiting', stopReason: null } as const;
        expect(wordStatus(card({ ...waiting, openRequests: 1 })).text).toBe('사용자 대기');
        expect(wordStatus(card({ ...waiting, active: true })).text).toBe('사용자 대기');
        expect(wordStatus(card(waiting)).text).toBe('이어서 탐색 가능');
        expect(wordStatus(card({ stopReason: 'Cancelled' })).text).toMatch(/^종료 · /u);
    });
});
describe('a comparison', () => {
    it('is offered only when an earlier run looked at the same target', () => {
        const run = card({ runId: 'run-2', startedAt: 2 });
        expect(comparable(run, [run])).toBe(false);
        expect(comparable(run, [run, card({ startedAt: 3 })])).toBe(false);
        expect(comparable(run, [run, card({ role: 'staff' })])).toBe(false);
        expect(comparable(run, [run, card()])).toBe(true);
    });
    it('names the run that lacks a feature', () => {
        const item = changeItem({ status: 'Added', reasons: ['stopped-early'] });
        expect(wordReasons(item)).toBe('이전 실행이 모두 보기 전에 끝남');
        expect(wordReasons({ ...item, status: 'NotObserved' })).toBe(
            '이번 실행이 모두 보기 전에 끝남'
        );
    });
});
describe('the start form', () => {
    it('asks for changes only in a confirmed sandbox', () => {
        const draft = { ...emptyDraft, url: ` ${origin}/ `, allow: ['create'] as const };
        const plain = toRequest({ ...draft, isolated: true, environment: 'staging' });
        expect(plain).toMatchObject({ url: origin + '/', environment: 'staging', ai: false });
        expect(plain).not.toHaveProperty('allow');
        expect(plain).not.toHaveProperty('login');
        const sandbox = { ...draft, environment: 'sandbox' } as const;
        expect(toRequest(sandbox)).not.toHaveProperty('isolated');
        expect(toRequest({ ...sandbox, isolated: true })).toMatchObject({
            isolated: true,
            allow: ['create'],
        });
    });
    it('builds on the newest finished run of the same target', () => {
        const draft = {
            ...emptyDraft,
            url: origin + '/',
            environment: 'sandbox',
            since: true,
        } as const;
        const runs = [
            card({ runId: 'open', status: 'Paused', stopReason: null }),
            card({ runId: 'failed', stopReason: 'Failed' }),
            card({ runId: 'elsewhere', origin: 'https://other.test' }),
            card({ runId: 'good', serviceId: 'custom' }),
            card({ runId: 'older' }),
        ];
        const base = findBase(draft, runs);
        expect(base?.runId).toBe('good');
        expect(toRequest(draft, base)).toMatchObject({ since: 'good', serviceId: 'custom' });
        expect(toRequest({ ...draft, since: false }, base)).not.toHaveProperty('since');
        expect(findBase({ ...draft, url: 'not an address' }, runs)).toBeUndefined();
    });
});
