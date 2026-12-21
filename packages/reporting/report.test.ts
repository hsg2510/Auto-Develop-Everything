import { expect, it } from 'vitest';
import type { FeatureRecord, ReportView, FeatureRelation, Evidence } from '@ade/contracts';
import { ReportBundleBuilder, ReportBundleRenderer } from './index.js';
import { projectTree } from './tree.js';

const serviceId = 'sample',
    runId = 'run',
    url = 'https://test.invalid';
function feature(id: string): FeatureRecord {
    return {
        id,
        name: id,
        description: '</script><img src=x onerror=bad()>',
        category: 'Tools',
        context: '',
        aliases: [],
        actionIds: [],
        stateIds: [],
        levels: ['Discovered'],
        confidence: 0.4,
        verdict: 'UNCHECKED',
        preconditions: [],
        inputs: [],
        constraints: [],
        expectedEffects: [],
        observedEffects: [],
        sideEffects: [],
        evidenceIds: ['e'],
        claims: [],
        paths: [],
        checks: [],
    };
}
function edge(from: string, to: string): FeatureRelation {
    return { from, to, kind: 'CONTAINS', basis: 'browser' };
}
const sha256 = 'a'.repeat(64);
const snapshot: Evidence = {
    serviceId,
    runId,
    id: 'e',
    kind: 'snapshot',
    path: 'evidence/' + sha256 + '.json',
    masked: true,
    sha256,
    bytes: 10,
    capturedAt: 1,
    collector: 'browser',
    expiresAt: null,
};
const report: ReportView = {
    schemaVersion: 1,
    revision: 2,
    serviceId,
    runId,
    url,
    profile: 'test',
    strategy: 'mixed',
    scope: {
        serviceId,
        origin: url,
        role: 'guest',
        isolated: false,
        allow: ['read'],
        environment: 'unknown',
        ai: false,
        screenshots: false,
        policyVersion: 1,
    },
    run: {
        version: 1,
        serviceId,
        runId,
        seq: 2,
        used: 1,
        aiCalls: 0,
        stagnant: 1,
        startedAt: 0,
        stopReason: 'ActionLimit',
        limits: {
            maxActions: 1,
            maxAi: 0,
            maxDepth: 1,
            maxDurationMs: 1000,
            stagnation: 1,
            workers: 1,
        },
    },
    durationMs: 10,
    partial: true,
    diagnostics: ['</script>'],
    features: [feature('f1'), feature('f2'), feature('f3')],
    relations: [edge('f1', 'f3'), edge('f2', 'f3')],
    states: [],
    transitions: [],
    attempts: [],
    evidence: [snapshot],
    scenarios: [],
    pending: [],
    discoveries: [],
};

it('renders the same revision and masked evidence in offline HTML and JSON without executable page text', () => {
    const [json, html] = new ReportBundleRenderer().render(report, ['json', 'html']);
    if (!json || !html) throw new Error('Expected a pair of files');
    expect(json.name).toBe('feature-map.json');
    expect(html.name).toBe('index.html');
    expect(html.content).not.toContain('<img src=x');
    expect(html.content).toContain("default-src 'none'");
    expect(html.content).not.toContain('<script src=');
    const embedded = /<script type="application\/json" id="report-data">([\s\S]+?)<\/script>/u.exec(
        html.content
    )?.[1];
    if (embedded === undefined) throw new Error('Missing data');
    expect(JSON.parse(embedded)).toEqual(JSON.parse(json.content));
    expect(JSON.parse(embedded)).toEqual(report);
});
it('keeps a snapshot and rejects missing or duplicate outputs', () => {
    const builder = new ReportBundleBuilder(report);
    expect(() => builder.build()).toThrow('Missing report');
    const single = builder.add('json').build();
    expect(() => builder.add('json')).toThrow('Duplicate');
    expect(builder.add('html').build()).toHaveLength(2);
    expect(single).toHaveLength(1);
});
const render = (overrides: Partial<ReportView>) =>
    new ReportBundleRenderer().render({ ...report, ...overrides }, ['html']);
it('rejects mixed run, evidence or revision, absent references and unsafe artifact links', () => {
    for (const bad of [
        { runId: 'other' },
        { serviceId: 'other' },
        { revision: 3 },
        { evidence: [] },
    ])
        expect(() => render(bad)).toThrow();
    for (const e of [
        { masked: false },
        { runId: 'other' },
        { serviceId: 'other' },
        { path: '../../private.json' },
        { path: 'https://other.test' },
    ])
        expect(() => render({ evidence: [{ ...snapshot, ...e }] })).toThrow();
    expect(() => render({ evidence: [{ ...snapshot, missing: true }] })).not.toThrow();
});
it('projects shared features once and rejects cycles even without a root', () => {
    const tree = projectTree(report);
    expect(tree[0]?.children[0]).toMatchObject({ id: 'f3', reference: false });
    expect(tree[1]?.children[0]).toMatchObject({ id: 'f3', reference: true });
    expect(() =>
        projectTree({ ...report, relations: [edge('f1', 'f2'), edge('f2', 'f1')] })
    ).toThrow('cycle');
    expect(() => projectTree({ ...report, relations: [edge('f1', 'missing')] })).toThrow(
        'Missing feature'
    );
});
