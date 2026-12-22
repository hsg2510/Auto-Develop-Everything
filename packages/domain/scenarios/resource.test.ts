import { describe, expect, it } from 'vitest';
import type { ResourceRecord } from '@ade/contracts';
import { markerFor, ResourceLedger, type ResourceInput } from './index.js';

function owned(id: string, ordinal: number, dependsOn: string[] = []): ResourceInput {
    return {
        id,
        serviceId: 'svc',
        runId: 'run',
        role: 'member',
        kind: '작업',
        marker: markerFor('run', ordinal),
        attemptId: 'create-' + id,
        createdAt: 10,
        basis: '새 행',
        evidenceIds: ['e'],
        location: { role: 'member', stateId: 's', path: [] },
        appearance: 'row',
        dependsOn,
    };
}
type Step = (ledger: ResourceLedger) => ResourceRecord;
const begin: Step = (ledger) => ledger.begin('a', 'd1', 20);
const retry: Step = (ledger) => ledger.begin('a', 'd2', 40);
const cleaned: Step = (ledger) => ledger.cleaned('a', 30);
const failed: Step = (ledger) => ledger.failed('a', 'no control', 30);
const unsure: Step = (ledger) => ledger.unconfirmed('a', 'not found', 30);
const block: Step = (ledger) => ledger.block('a', 'edited by someone', 30);
const skip: Step = (ledger) => ledger.skip('a', 'cleanup disabled', 30);

describe('resource ledger', () => {
    it('registers proven records once', () => {
        const ledger = new ResourceLedger();
        const record = ledger.register(owned('a', 1));
        expect(record.cleanup).toEqual({
            status: 'Pending',
            reason: null,
            attemptIds: [],
            updatedAt: 10,
        });
        expect(Object.isFrozen(record.cleanup) && Object.isFrozen(record.location.path)).toBe(true);
        expect(ledger.owns(record.marker)).toBe(true);
        expect(ledger.owns(record.marker.slice(0, -1))).toBe(false);
        expect(ledger.byMarker(record.marker)).toBe(record);
        expect(ledger.byMarker(markerFor('run', 9))).toBeUndefined();
        expect(ledger.observe('a', 'row 완료').appearance).toBe('row 완료');
        const location = { ...record.location, stateId: 'detail' };
        expect(ledger.observe('a', '제목', location)).toMatchObject({
            appearance: '제목',
            location,
        });
    });
    it.each<[string, Partial<ResourceInput>]>([
        ['the same marker', { id: 'b', attemptId: 'x' }],
        ['the same attempt', { id: 'b', marker: markerFor('run', 2) }],
        ['the same ID', { attemptId: 'x', marker: markerFor('run', 2) }],
    ])('refuses %s twice', (_, patch) => {
        const ledger = new ResourceLedger();
        ledger.register(owned('a', 1));
        expect(() => ledger.register({ ...owned('a', 1), ...patch })).toThrow('already registered');
        expect(ledger.snapshot()).toHaveLength(1);
    });
    it.each<[string, Partial<ResourceInput>]>([
        ['evidence', { evidenceIds: [] }],
        ['an attempt', { attemptId: '' }],
        ['a run marker', { marker: 'task 1' }],
        ['a known parent', { dependsOn: ['missing'] }],
        ['another parent than itself', { dependsOn: ['a'] }],
    ])('needs %s', (_, patch) => {
        const ledger = new ResourceLedger();
        expect(() => ledger.register({ ...owned('a', 1), ...patch })).toThrow();
        expect(ledger.snapshot()).toEqual([]);
    });

    it.each<[string, Step[], ResourceRecord['cleanup']]>([
        ['started', [begin], cleanup('InProgress', null, ['d1'], 20)],
        ['cleaned', [begin, cleaned], cleanup('Cleaned', null, ['d1'], 30)],
        ['failed', [begin, failed], cleanup('Failed', 'no control', ['d1'], 30)],
        ['unreachable', [failed], cleanup('Failed', 'no control', [], 30)],
        ['retried', [begin, failed, retry], cleanup('InProgress', null, ['d1', 'd2'], 40)],
        ['resumed after a crash', [begin, retry], cleanup('InProgress', null, ['d1', 'd2'], 40)],
        ['unconfirmed', [begin, unsure], cleanup('Unconfirmed', 'not found', ['d1'], 30)],
        ['blocked', [block], cleanup('Blocked', 'edited by someone', [], 30)],
        ['skipped', [skip], cleanup('Skipped', 'cleanup disabled', [], 30)],
    ])('can be %s', (_, steps, expected) => {
        const ledger = new ResourceLedger();
        ledger.register(owned('a', 1));
        for (const step of steps) expect(step(ledger)).toBe(ledger.snapshot()[0]);
        expect(ledger.snapshot()[0]?.cleanup).toEqual(expected);
    });
    it.each<[string, Step[]]>([
        ['clean without an attempt', [cleaned]],
        ['clean after a failure', [begin, failed, cleaned]],
        ['delete a cleaned record again', [begin, cleaned, retry]],
        ['delete a blocked record', [block, begin]],
        ['delete an unconfirmed record', [begin, unsure, retry]],
        ['delete a skipped record', [skip, begin]],
        ['fail after cleaning', [begin, cleaned, failed]],
        ['skip during a deletion', [begin, skip]],
        ['observe a cleaned record', [begin, cleaned, (ledger) => ledger.observe('a', 'x')]],
        ['fail without a reason', [begin, (ledger) => ledger.failed('a', '', 1)]],
    ])('cannot %s', (_, steps) => {
        const ledger = new ResourceLedger();
        ledger.register(owned('a', 1));
        for (const step of steps.slice(0, -1)) step(ledger);
        const before = ledger.snapshot();
        expect(() => steps.at(-1)!(ledger)).toThrow();
        expect(ledger.snapshot()).toEqual(before);
    });
    it('no longer owns a cleaned record', () => {
        const ledger = new ResourceLedger();
        const { marker } = ledger.register(owned('a', 1));
        begin(ledger);
        expect(ledger.owns(marker)).toBe(true);
        cleaned(ledger);
        expect(ledger.owns(marker)).toBe(false);
        expect(ledger.markers()).toEqual([]);
        expect(ledger.byMarker(marker)?.cleanup.status).toBe('Cleaned');
    });
});
function cleanup(
    status: ResourceRecord['cleanup']['status'],
    reason: string | null,
    attemptIds: string[],
    updatedAt: number
): ResourceRecord['cleanup'] {
    return { status, reason, attemptIds, updatedAt };
}

function family(): ResourceLedger {
    const ledger = new ResourceLedger();
    ledger.register(owned('project', 1));
    ledger.register(owned('task', 2, ['project']));
    ledger.register(owned('comment', 3, ['task']));
    ledger.register(owned('tag', 4));
    ledger.register(owned('link', 5, ['task', 'tag']));
    return ledger;
}
function order(ledger: ResourceLedger): string[] {
    return ledger.cleanupOrder().map(({ id }) => id);
}

describe('cleanup order', () => {
    it('puts every dependent before the records it needs', () => {
        const ids = order(family());
        expect(ids).toHaveLength(5);
        for (const [child, parent] of [
            ['task', 'project'],
            ['comment', 'task'],
            ['link', 'task'],
            ['link', 'tag'],
        ])
            expect(ids.indexOf(child!)).toBeLessThan(ids.indexOf(parent!));
    });
    it('keeps a parent until all dependents are cleaned', () => {
        const ledger = family();
        expect(ledger.blockers('task').map(({ id }) => id)).toEqual(['comment', 'link']);
        expect(() => ledger.begin('project', 'd', 1)).toThrow('Dependent records remain');
        for (const id of order(ledger)) {
            ledger.begin(id, 'delete-' + id, 1);
            ledger.cleaned(id, 2);
        }
        expect(order(ledger)).toEqual([]);
        expect(ledger.snapshot().every(({ cleanup: c }) => c.status === 'Cleaned')).toBe(true);
    });
    it('leaves out parents of records that will stay', () => {
        const ledger = family();
        ledger.block('comment', 'edited by someone', 1);
        expect(order(ledger)).toEqual(['link', 'tag']);
        expect(ledger.blockers('task').map(({ id }) => id)).toEqual(['comment', 'link']);
        ledger.begin('link', 'd', 1);
        ledger.failed('link', 'timeout', 2);
        // A failed deletion may be tried again, so its other parent still waits in line.
        expect(order(ledger)).toEqual(['link', 'tag']);
    });
    it('continues from restored records', () => {
        const ledger = family();
        ledger.begin('link', 'd', 1);
        const restored = new ResourceLedger();
        for (const record of ledger.snapshot()) restored.put(structuredClone(record));
        expect(restored.snapshot()).toEqual(ledger.snapshot());
        expect(order(restored)).toEqual(order(ledger));
        expect(restored.cleaned('link', 2).cleanup.attemptIds).toEqual(['d']);
        expect(() => restored.register(owned('new', 1))).toThrow('already registered');
        expect(() => restored.cleaned('missing', 2)).toThrow('Unknown record');
    });
    it('does not loop on records that name each other', () => {
        const ledger = new ResourceLedger();
        const a = ledger.register(owned('a', 1));
        ledger.register(owned('b', 2, ['a']));
        ledger.put({ ...a, dependsOn: ['b'] });
        expect(ledger.cleanupOrder()).toEqual([]);
    });
});
