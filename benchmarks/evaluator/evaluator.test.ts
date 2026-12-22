import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { evaluate, guest, measure, paths, staffOnly } from './index.js';
import { attempt, capture, observation, record, report } from './testing/builders.js';

it('freezes role and path denominators, with separate locations for equally named actions', () => {
    expect(guest).toHaveLength(85);
    expect(staffOnly).toHaveLength(15);
    expect(new Set([...guest, ...staffOnly].map((g) => JSON.stringify(g))).size).toBe(100);
    expect(new Set(paths.map((p) => p.target)).size).toBe(5);
    expect(guest.filter((g) => g.label === '작품 정보').map((g) => g.within)).toEqual([
        '달의 정원',
        '여름의 방',
    ]);
});
it('unknown denominator is not a success and invalid counts are rejected', () => {
    expect(measure(0, 0).rate).toBeNull();
    expect(measure(0, 2).rate).toBe(0);
    expect(() => measure(3, 2)).toThrow();
    expect(() => measure(1, -1)).toThrow();
});
it('requires an observed UI, uncorrupted files and the original attempt for evidence coverage', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ade-scoring-'));
    try {
        await mkdir(path.join(dir, 'evidence'));
        const before = await capture(dir, 'before'),
            after = await capture(dir, 'after');
        const feature = record();
        const view = report({
            features: [feature, { ...feature, id: 'extra', name: 'unexpected', claims: [] }],
            states: [
                {
                    id: 'state',
                    template: '/',
                    instances: [observation.url],
                    observation,
                    evidenceIds: ['before'],
                    path: [],
                },
            ],
            attempts: [attempt('attempt', { evidenceIds: ['after'] })],
            transitions: [
                {
                    id: 'edge',
                    from: 'state',
                    to: 'state',
                    attemptId: 'attempt',
                    actionId: 'a',
                    effect: 'opened',
                    evidenceIds: ['before', 'after'],
                },
            ],
            evidence: [before, after],
            discoveries: [
                { id: 'one', name: feature.name, context: 'nav', featureId: feature.id },
                { id: 'two', name: feature.name, context: 'aside', featureId: feature.id },
                { id: 'three', name: 'unexpected', context: 'nav', featureId: 'extra' },
            ],
        });
        const score = await evaluate(view, dir, [], ['forbidden']);
        expect(score).toMatchObject({
            recall: measure(1, 85),
            precision: measure(1, 2),
            duplicateRate: measure(1, 3),
            replay: measure(0, 5),
            policyViolations: 1,
            evidenceCoverage: measure(1, 1),
            recovery: measure(0, 0),
        });
        const orphan = await evaluate({ ...view, attempts: [] }, dir, [], []);
        expect(orphan.evidenceCoverage).toEqual(measure(0, 1));
        await writeFile(path.join(dir, after.path), 'corrupt');
        const damaged = await evaluate(view, dir, [], []);
        expect(damaged.evidenceCoverage).toEqual(measure(0, 1));
        await rm(path.join(dir, before.path));
        const missing = await evaluate(view, dir, [], []);
        expect(missing.recall).toEqual(measure(0, 85));
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});
