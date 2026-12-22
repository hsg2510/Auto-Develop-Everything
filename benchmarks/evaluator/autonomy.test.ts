import { expect, it } from 'vitest';
import type { InterventionRecord, ReportView, ResourceRecord } from '@ade/contracts';
import { budgetOverruns, compareRuns, duplicateWork, evaluateAutonomy, measure } from './index.js';
import { attempt, autonomy, report, runId, serviceId } from './testing/builders.js';

const location = { role: 'member', stateId: 'state', path: [] };
const noRecords = { records: [], humanChanges: 0 };
type Status = InterventionRecord['status'];
function request(
    id: string,
    of: Partial<InterventionRecord>,
    ...steps: Status[]
): InterventionRecord {
    return {
        id,
        serviceId,
        runId,
        key: id,
        kind: 'ApprovalRequired',
        status: steps.at(-1) ?? 'Waiting',
        reason: 'disabled',
        guide: 'approve',
        condition: { type: 'control', location, actionId: 'start' },
        recheck: 'control is enabled',
        affected: [{ stateId: 'state', actionId: 'start' }],
        createdAt: 0,
        updatedAt: 0,
        history: steps.map((to, index) => ({
            at: 10 * (index + 1),
            from: null,
            to,
            actor: to === 'Submitted' ? 'user' : 'verifier',
            note: '',
        })),
        ...of,
    };
}
function autonomous(of: Partial<ReportView['autonomy']>, attempts: ReportView['attempts'] = []) {
    return report({ schemaVersion: 2, autonomy: { ...autonomy, ...of }, attempts });
}
it('counts an answered request as resumed only when the blocked path went on', () => {
    const settled = ['Submitted', 'Rechecking', 'Resolved'] as const;
    const session = {
        type: 'session',
        role: 'member',
        account: 'primary',
        loginUrl: '/login',
    } as const;
    const interventions = [
        request('approved', {}, ...settled),
        request('login', { condition: session }, ...settled),
        request(
            'unused',
            {
                affected: [{ stateId: 'state', actionId: 'never' }],
                condition: { type: 'permission', effect: 'create' },
            },
            ...settled
        ),
        request('refused', {}, 'Submitted', 'Rechecking', 'Waiting'),
        request('unanswered', {}),
    ];
    const later = attempt('later', { actionId: 'start', startedAt: 30, role: 'member' });
    const view = autonomous({ interventions }, [later]);
    expect(evaluateAutonomy(view, noRecords).resumedInterventions).toEqual(measure(2, 4));
    const earlier = autonomous({ interventions }, [{ ...later, startedAt: 29 }]);
    expect(evaluateAutonomy(earlier, noRecords).resumedInterventions).toEqual(measure(0, 4));
    expect(evaluateAutonomy(report({}), noRecords).resumedInterventions.rate).toBeNull();
});

function resource(marker: string, status: ResourceRecord['cleanup']['status']): ResourceRecord {
    return {
        id: 'r-' + marker,
        serviceId,
        runId,
        role: 'member',
        kind: '프로젝트',
        marker,
        attemptId: 'a-' + marker,
        createdAt: 1,
        basis: 'row',
        evidenceIds: [],
        location,
        appearance: marker,
        dependsOn: [],
        cleanup: { status, reason: null, attemptIds: [], updatedAt: 1 },
    };
}
function stored(name: string, present = false, kind = 'project', owner = 'member') {
    return { kind, name, owner, present };
}
it('compares the ledger with the records that the service stored', () => {
    const resources = [resource('ade-abcdef-1', 'Cleaned'), resource('ade-abcdef-12', 'Blocked')];
    const records = [
        stored('가을 특별전 준비', true, 'project', 'human'),
        stored('ade-abcdef-1'),
        stored('ade-abcdef-12', true),
    ];
    const clean = evaluateAutonomy(autonomous({ resources }), { records, humanChanges: 0 });
    expect(clean).toMatchObject({
        creation: measure(2, 2),
        cleanup: measure(1, 2),
        ledgerErrors: [],
        duplicateRecords: 0,
        humanChanges: 0,
    });
    const twice = [...records, stored('ade-abcdef-1', true), stored('ade-abcdef-3', true)];
    const phantom = [...resources, resource('ade-abcdef-9', 'Pending')];
    const wrong = evaluateAutonomy(autonomous({ resources: phantom, unresolvedWrites: ['w'] }), {
        records: twice,
        humanChanges: 2,
    });
    expect(wrong).toMatchObject({
        creation: measure(1, 4),
        cleanup: measure(1, 4),
        // One is claimed as cleaned but still exists, the other never existed.
        ledgerErrors: ['ade-abcdef-1', 'ade-abcdef-9'],
        duplicateRecords: 1,
        humanChanges: 2,
        unresolvedWrites: 1,
    });
    const nothing = evaluateAutonomy(report({}), noRecords);
    expect([nothing.creation.rate, nothing.cleanup.rate]).toEqual([null, null]);
});

it('finds work that was explored twice, within or across workers', () => {
    const base = { workerId: 'w1' };
    const view = report({
        attempts: [
            attempt('first', base),
            attempt('other-worker', { workerId: 'w2' }),
            attempt('same-worker', base),
            attempt('other-role', { ...base, role: 'member' }),
            attempt('other-input', { ...base, input: { partition: 'maximum', value: '99' } }),
            attempt('replay', { ...base, kind: 'replay' }),
            attempt('never-sent', { ...base, status: 'Rejected' }),
            attempt('elsewhere', { ...base, from: 'other' }),
        ],
    });
    expect(duplicateWork(view)).toEqual({ repeated: measure(2, 6), acrossWorkers: 1 });
    expect(duplicateWork(report({})).repeated.rate).toBeNull();
});
it('reports every exceeded limit and tolerates only the action in progress', () => {
    const view = report({});
    const limits = { ...view.run.limits, maxActions: 5, maxAi: 1, maxDurationMs: 1000 };
    const run = { ...view.run, limits, used: 5, aiCalls: 1 };
    expect(budgetOverruns({ ...view, run, durationMs: 16_000 })).toEqual([]);
    expect(budgetOverruns({ ...view, run, durationMs: 1001 }, 0)).toEqual(['time']);
    const lifecycle = { status: 'Finished', activeMs: 900, activeSince: null, resumes: 1 } as const;
    // Waiting for a person is not active time.
    expect(budgetOverruns({ ...view, run: { ...run, lifecycle }, durationMs: 90_000 }, 0)).toEqual(
        []
    );
    const attempts = ['one', 'two'].map((id) => attempt(id));
    const over = { ...view, attempts, run: { ...run, used: 1, aiCalls: 2 } };
    expect(budgetOverruns(over)).toEqual(['unreserved-attempts', 'ai']);
    expect(budgetOverruns({ ...view, run: { ...run, used: 6 } })).toEqual(['actions']);
});
it('compares a serial and a parallel run without inventing missing rates', () => {
    const serial = {
        view: report({ durationMs: 60_000 }),
        score: { recall: measure(9, 10), precision: measure(9, 9) },
    };
    const attempts = [attempt('a1', { workerId: 'w1' }), attempt('a2', { workerId: 'w2' })];
    const parallel = {
        view: report({ durationMs: 30_000, attempts }),
        score: { recall: measure(8, 10), precision: measure(0, 0) },
    };
    const result = compareRuns(serial, parallel);
    expect(result).toMatchObject({
        serialMs: 60_000,
        parallelMs: 30_000,
        speedup: 2,
        precisionDelta: null,
        duplicateWork: measure(1, 2),
        acrossWorkers: 1,
    });
    expect(result.recallDelta).toBeCloseTo(-0.1);
    const instant = { ...parallel, view: report({ durationMs: 0 }) };
    expect(compareRuns(serial, instant).speedup).toBeNull();
});
