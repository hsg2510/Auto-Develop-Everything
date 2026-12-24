import { expect, it } from 'vitest';
import type { Criterion, Spec } from '@ade/contracts';
import { digestOf } from './digest.js';
import { subjectDigest } from './index.js';
import { criterion, probe, spec } from './testing/state.js';

const base = criterion('TODO-01');
const field = { name: 'Title', kind: 'text', required: true, accepts: '1–100', rejects: 'Error' };
const digest = (change: Partial<Criterion> = {}, feature: Partial<Spec> = {}) =>
    subjectDigest(spec('TODO', { fields: [field], ...feature }), { ...base, ...change });

it('QA-RUN-20 changes with the statement, its context and the code', () => {
    const changed = [
        digest({ title: 'Other' }),
        digest({ given: [...base.given, ...base.when], when: [] }),
        digest({ expected: ['Other'] }),
        digest({}, { route: '/other' }),
        digest({}, { roles: ['admin'] }),
        digest({}, { preconditions: [] }),
        digest({}, { exclusions: ['Sharing'] }),
        digest({}, { exclusions: ['Printing'] }),
        digest({}, { fields: [{ ...field, required: false }] }),
        digest({}, { codeDigest: 'f'.repeat(24) }),
    ];
    expect(digest()).toMatch(/^[a-f\d]{24}$/u);
    expect(new Set([digest(), ...changed]).size).toBe(changed.length + 1);
});

it('stays the same when only the place of the statement changes', () => {
    expect(digest({ line: 99 })).toBe(digest());
    expect(digest({ risk: 'high', check: 'e2e' })).toBe(digest());
    expect(digest({}, { file: 'docs/specs/moved.md', code: ['src/moved.ts'] })).toBe(digest());
    expect(digest({}, { criteria: [base], unknowns: ['Open'] })).toBe(digest());
});

it('covers the text of a question', () => {
    const feature = spec('TODO');
    const one = subjectDigest(feature, probe('TODO-Q01', { question: 'Is it quick?' }));
    expect(subjectDigest(feature, probe('TODO-Q01', { question: 'Is it quick?', line: 2 }))).toBe(
        one
    );
    expect(subjectDigest(feature, probe('TODO-Q01', { question: 'Is it slow?' }))).not.toBe(one);
});

it('ignores the order of keys but not the order of a list', () => {
    expect(digestOf([{ a: 1, b: { c: 2, d: 3 } }])).toBe(digestOf([{ b: { d: 3, c: 2 }, a: 1 }]));
    expect(digestOf(['a', 'b'])).not.toBe(digestOf(['b', 'a']));
});
