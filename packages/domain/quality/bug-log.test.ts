import { expect, it } from 'vitest';
import { bugSchema, type QaSignal } from '@ade/contracts';
import { BugLog, signalFindings } from './index.js';
import { bug, charter, finding } from './testing/state.js';

function distinct(...details: readonly string[]): number {
    const signals = details.map((detail): QaSignal => ({ kind: 'page-error', detail }));
    return signalFindings(charter(), [], signals).length;
}

it('opens a new bug with everything that is needed to see it again', () => {
    const log = new BugLog([]);
    const saved = log.report(finding(), 50);
    expect(saved).toMatchObject({
        status: 'open',
        specId: 'TODO',
        subjectId: 'TODO-01',
        role: 'member',
        start: '/todos',
        steps: [{ kind: 'reload' }],
        firstSeenAt: 50,
        lastSeenAt: 50,
        seen: 1,
        reopened: 0,
    });
    expect(saved.id).toMatch(/^BUG-[\dA-F]{8}$/u);
    expect(bugSchema.parse(saved)).toEqual(saved);
    expect(log.all()).toEqual([saved]);
    expect(Object.isFrozen(saved)).toBe(true);
    expect(log.find('BUG-00000000')).toBeUndefined();
    expect(log.report(finding({ title: ' ', steps: [] }), 51).title).toBe(charter().title);
});

it('recognizes a known bug by its subject and check, whatever the texts say', () => {
    const log = new BugLog([]);
    const first = log.report(finding(), 50);
    const again = log.report(
        finding({
            check: { present: true, text: 'Milk', kind: 'text' },
            title: 'Other title',
            actual: 'Other text',
            severity: 'critical',
            steps: [{ kind: 'back' }],
        }),
        60
    );
    expect(again).toMatchObject({
        id: first.id,
        firstSeenAt: 50,
        lastSeenAt: 60,
        seen: 2,
        reopened: 0,
        title: 'Other title',
        severity: 'critical',
        steps: [{ kind: 'back' }],
    });
    expect(log.all()).toEqual([again]);
    const otherCheck = finding({ check: { kind: 'text', text: 'Milk', present: false } });
    expect(log.report(otherCheck, 70).id).not.toBe(first.id);
    expect(log.report(finding({ charter: charter({ id: 'TODO-02' }) }), 70).id).not.toBe(first.id);
});

it('shares one bug between charters that meet the same error', () => {
    const log = new BugLog([]);
    const error = (id: string, detail: string, specId = 'TODO') => {
        const [found] = signalFindings(
            charter({ id, specId, start: '/' + id.toLowerCase(), role: 'admin' }),
            [],
            [{ kind: 'server-error', detail }]
        );
        return log.report(found!, 10);
    };
    const first = error('TODO-01', '500 GET /todos/7f9c24e8-3b12-4f6a-9d31-0c5e8a7b1d42?page=2');
    const second = error('TODO-02', '500 GET /todos/0b4d91aa-77fe-4c03-8a25-e6f1c2d3b4a5?page=13');
    // The steps begin on the screen of the charter that ran last, so both have to move together.
    expect(second).toMatchObject({
        id: first.id,
        seen: 2,
        subjectId: 'TODO-02',
        start: '/todo-02',
        role: 'admin',
    });
    expect(error('TODO-01', '500 GET /notes/1').id).not.toBe(first.id);
    expect(error('NOTE-01', '500 GET /todos/0b4d91aa?page=2', 'NOTE').id).not.toBe(first.id);
});

it('reopens a bug that comes back', () => {
    const settled = finding();
    const known = new BugLog([]).report(settled, 1);
    for (const status of ['closed', 'needs-test'] as const) {
        const log = new BugLog([{ ...known, status }]);
        expect(log.report(settled, 9)).toMatchObject({
            status: 'open',
            firstSeenAt: 1,
            lastSeenAt: 9,
            seen: 2,
            reopened: 1,
        });
        expect(log.report(settled, 10)).toMatchObject({ seen: 3, reopened: 1 });
    }
});

it('settles a retest by its result and by the tests', () => {
    const log = new BugLog([bug('2'), bug('1', { status: 'closed' })]);
    expect(log.find('BUG-00000001')?.status).toBe('closed');
    const [one, two] = ['BUG-00000001', 'BUG-00000002'];
    expect(log.settle(two, { reproduced: true, tested: true }, 200)).toMatchObject({
        status: 'open',
        seen: 2,
        reopened: 0,
        lastSeenAt: 200,
    });
    expect(log.settle(two, { reproduced: false, tested: false }, 300)).toMatchObject({
        status: 'needs-test',
        seen: 2,
        lastSeenAt: 200,
    });
    expect(log.settle(two, { reproduced: false, tested: true }, 400).status).toBe('closed');
    expect(log.settle(one, { reproduced: true, tested: true }, 500)).toMatchObject({
        status: 'open',
        reopened: 1,
        lastSeenAt: 500,
    });
    // The test that named the bug was deleted.
    log.settle(one, { reproduced: false, tested: true }, 600);
    expect(log.settle(one, { reproduced: false, tested: false }, 700).status).toBe('needs-test');
    expect(log.all().map(({ id }) => id)).toEqual([one, two]);
    expect(() => log.settle('BUG-00000009', { reproduced: true, tested: true }, 1)).toThrow(
        'Unknown bug'
    );
});

it('reports every distinct error of a visit once', () => {
    const signals: QaSignal[] = [
        { kind: 'page-error', detail: 'TypeError at entry 3f9a1c2e, line 12' },
        { kind: 'write-blocked', detail: 'POST https://pay.example' },
        { kind: 'page-error', detail: 'TypeError at entry b07d55f1, line 340' },
        { kind: 'server-error', detail: 'TypeError at entry 3f9a1c2e, line 12' },
        { kind: 'page-error', detail: 'RangeError at entry 3f9a1c2e, line 12' },
    ];
    const steps = [{ kind: 'reload' }] as const;
    const found = signalFindings(charter(), steps, signals);
    expect(found.map(({ oracle, actual }) => [oracle, actual])).toEqual([
        ['page-error', signals[0]!.detail],
        ['server-error', signals[3]!.detail],
        ['page-error', signals[4]!.detail],
    ]);
    expect(found[0]).toMatchObject({
        charter: charter(),
        steps,
        check: { kind: 'clean', signal: 'page-error' },
        title: '화면 오류: ' + signals[0]!.detail,
        severity: 'major',
        testLevel: 'e2e',
    });
    expect(signalFindings(charter(), steps, [signals[1]!])).toEqual([]);
});

it('does not mistake ordinary words for identifiers', () => {
    expect(distinct('facade is missing', 'decade is missing')).toBe(2);
    expect(distinct('at 0x7f3a2b1c', 'at 0xb00c4d5e')).toBe(1);
    expect(distinct('port 5173', 'port 80')).toBe(1);
});

it('gives a long error a title that can be saved', () => {
    const detail = '🙂'.repeat(2048);
    const [found] = signalFindings(charter(), [], [{ kind: 'page-error', detail }]);
    const saved = new BugLog([]).report(found!, 1);
    expect(saved.actual).toBe(detail);
    expect(saved.title.length).toBeLessThan(140);
    expect(saved.title.isWellFormed()).toBe(true);
    const [silent] = signalFindings(charter(), [], [{ kind: 'server-error', detail: '' }]);
    expect(silent?.title).toBe('서버 오류');
});
