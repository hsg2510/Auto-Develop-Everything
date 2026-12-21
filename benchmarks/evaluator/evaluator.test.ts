import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { reportSchema, type FeatureRecord, type Evidence } from '@ade/contracts';
import { evaluate, guest, measure, paths, staffOnly } from './index.js';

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
const serviceId = 'site',
    runId = 'run';
const action = {
    kind: 'click',
    name: '전시 둘러보기',
    id: 'a',
    role: 'link',
    context: 'nav',
    disabled: false,
    sensitive: false,
    ambiguous: false,
} as const;
const observation = {
    url: 'https://example.org/',
    revision: 'rev',
    actions: [action],
    stable: true,
    network: [],
    dialogs: [],
    headings: [],
    summary: '',
    title: 'Museum',
};
async function capture(dir: string, id: string): Promise<Evidence> {
    const data = Buffer.from(JSON.stringify({ ...observation, revision: id }));
    const sha256 = createHash('sha256').update(data).digest('hex');
    const file = 'evidence/' + sha256 + '.json';
    await writeFile(path.join(dir, file), data);
    return {
        serviceId,
        runId,
        id,
        path: file,
        sha256,
        masked: true,
        capturedAt: 1,
        collector: 'test',
        kind: 'snapshot',
        bytes: data.length,
        expiresAt: null,
    };
}
function record(): FeatureRecord {
    return {
        id: 'feature',
        name: action.name,
        description: '',
        category: 'nav',
        context: 'nav',
        aliases: [],
        actionIds: ['a'],
        stateIds: ['state'],
        levels: ['Discovered', 'Executed', 'Observed'],
        confidence: 0.8,
        verdict: 'UNCHECKED',
        preconditions: [],
        inputs: [],
        constraints: [],
        expectedEffects: [],
        observedEffects: ['opened'],
        sideEffects: [],
        evidenceIds: ['before', 'after'],
        claims: [
            {
                id: 'claim',
                origin: 'browser',
                level: 'Observed',
                statement: 'opened',
                attemptId: 'attempt',
                evidenceIds: ['before', 'after'],
            },
        ],
        paths: [['a']],
        checks: [],
    };
}
it('requires an observed UI, uncorrupted files and the original attempt for evidence coverage', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ade-scoring-'));
    try {
        await mkdir(path.join(dir, 'evidence'));
        const before = await capture(dir, 'before'),
            after = await capture(dir, 'after');
        const feature = record();
        const view = reportSchema.parse({
            schemaVersion: 1,
            serviceId,
            runId,
            url: observation.url,
            profile: 'test',
            strategy: 'mixed',
            revision: 1,
            durationMs: 1,
            partial: false,
            diagnostics: [],
            scope: {
                serviceId,
                origin: 'https://example.org',
                environment: 'unknown',
                role: 'guest',
                isolated: false,
                allow: ['read'],
                ai: false,
                screenshots: false,
                policyVersion: 1,
            },
            run: {
                version: 1,
                runId,
                serviceId,
                seq: 1,
                used: 1,
                aiCalls: 0,
                stagnant: 0,
                limits: {
                    maxActions: 1,
                    maxDepth: 1,
                    maxAi: 0,
                    maxDurationMs: 1,
                    stagnation: 1,
                    workers: 1,
                },
                startedAt: 0,
                stopReason: 'ActionLimit',
            },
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
            attempts: [
                {
                    id: 'attempt',
                    kind: 'explore',
                    actionId: 'a',
                    from: 'state',
                    featureId: 'feature',
                    effect: 'read',
                    status: 'Observed',
                    reason: null,
                    startedAt: 0,
                    evidenceIds: ['after'],
                },
            ],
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
            relations: [],
            pending: [],
            scenarios: [],
            discoveries: [
                { id: 'one', name: feature.name, context: 'nav', featureId: feature.id },
                { id: 'two', name: feature.name, context: 'aside', featureId: feature.id },
                { id: 'three', name: 'unexpected', context: 'nav', featureId: 'extra' },
            ],
        });
        const report = await evaluate(view, dir, [], ['forbidden']);
        expect(report).toMatchObject({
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
