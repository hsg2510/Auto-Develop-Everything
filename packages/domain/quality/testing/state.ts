import type { Bug, Charter, Criterion, Probe, QaConclusion, Spec, TestCase } from '@ade/contracts';
import { subjectDigest, type Finding, type QaState } from '../index.js';

export function criterion(id: string, patch: Partial<Criterion> = {}): Criterion {
    return {
        id,
        title: 'Title of ' + id,
        given: ['The list is open'],
        when: ['Press ‘Add’'],
        expected: ['The entry is in the list'],
        check: 'qa',
        risk: 'normal',
        byCase: false,
        line: 10,
        ...patch,
    };
}
export function probe(id: string, patch: Partial<Probe> = {}): Probe {
    return { id, question: 'Question of ' + id, line: 40, ...patch };
}
export function spec(id: string, patch: Partial<Spec> = {}): Spec {
    return {
        id,
        title: 'Feature ' + id,
        status: 'ready',
        file: `docs/specs/${id}.md`,
        route: '/todos',
        roles: ['member', 'admin'],
        code: ['src/todos.ts'],
        codeDigest: 'a'.repeat(24),
        purpose: 'Remember things to do',
        exclusions: [],
        preconditions: ['The list can be opened'],
        criteria: [],
        fields: [],
        probes: [],
        unknowns: [],
        ...patch,
    };
}
export function testCase(ids: readonly string[], patch: Partial<TestCase> = {}): TestCase {
    return {
        file: 'src/todos.test.ts',
        line: 1,
        title: ids.join(' ') + ' works',
        level: 'unit',
        ids,
        active: true,
        ...patch,
    };
}
export function bug(digits: string, patch: Partial<Bug> = {}): Bug {
    return {
        version: 1,
        id: 'BUG-' + digits.padStart(8, '0'),
        status: 'open',
        severity: 'major',
        title: 'The entry is missing',
        specId: 'TODO',
        subjectId: 'TODO-01',
        oracle: 'spec',
        role: 'member',
        start: '/todos',
        steps: [{ kind: 'reload' }],
        check: { kind: 'text', text: 'Milk', present: true },
        expected: 'The entry is in the list',
        actual: 'The list is empty',
        testLevel: 'e2e',
        testReason: 'Only a reload shows it',
        firstSeenAt: 100,
        lastSeenAt: 100,
        seen: 1,
        reopened: 0,
        ...patch,
    };
}
export function state(patch: Partial<QaState> = {}): QaState {
    return {
        specs: [],
        problems: [],
        warnings: [],
        tests: [],
        bugs: [],
        ledger: { version: 1, entries: [] },
        ...patch,
    };
}
/** A ledger in which every subject of the features has the given result. */
export function ledgerOf(
    specs: readonly Spec[],
    result: QaState['ledger']['entries'][number]['result'] = 'passed'
): QaState['ledger'] {
    const entries = specs.flatMap((item) =>
        [...item.criteria, ...item.probes].map((subject) => ({
            id: subject.id,
            result,
            digest: subjectDigest(item, subject),
            at: 1,
        }))
    );
    return { version: 1, entries };
}
export function charter(patch: Partial<Charter> = {}): Charter {
    return {
        id: 'TODO-01',
        kind: 'criterion',
        specId: 'TODO',
        title: 'An added entry is in the list',
        start: '/todos',
        role: 'member',
        given: [],
        when: [],
        expected: ['The entry is in the list'],
        risk: 'normal',
        digest: 'b'.repeat(24),
        ...patch,
    };
}
export function finding(patch: Partial<Finding> = {}): Finding {
    return {
        charter: charter(),
        oracle: 'spec',
        steps: [{ kind: 'reload' }],
        check: { kind: 'text', text: 'Milk', present: true },
        title: 'The entry is missing',
        expected: 'The entry is in the list',
        actual: 'The list is empty',
        severity: 'major',
        testLevel: 'e2e',
        testReason: 'Only a reload shows it',
        ...patch,
    };
}
export function conclusion(patch: Partial<QaConclusion> = {}): QaConclusion {
    return {
        kind: 'conclude',
        verdict: 'passed',
        checks: [],
        title: 'Title',
        expected: 'Expected',
        actual: '',
        severity: 'major',
        testLevel: 'e2e',
        testReason: 'Reason',
        ...patch,
    };
}
