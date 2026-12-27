import { expect, it } from 'vitest';
import {
    UNLIMITED,
    reportSchema,
    sessionSchema,
    type AutonomyView,
    type FeatureRecord,
    type ReportView,
    type FeatureRelation,
    type Evidence,
    type ResourceRecord,
} from '@ade/contracts';
import { ReportBundleBuilder, ReportBundleRenderer } from './index.js';
import { ReportLabels } from './labels.js';
import { projectTree } from './tree.js';
import { hostile, poison } from './testing/hostile.js';
import { sampleView } from './testing/sample.js';
import { shopView } from './testing/shop.js';
import { source, withSource } from './testing/source.js';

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

function autonomyOf(view: ReportView): AutonomyView {
    if (!view.autonomy) throw new Error('Expected autonomy');
    return view.autonomy;
}
const autonomy = autonomyOf(sampleView);
const rebuild = (change: Partial<AutonomyView>) => () =>
    new ReportBundleBuilder({ ...sampleView, autonomy: { ...autonomy, ...change } });
function first<T>(items: readonly T[]): T {
    const [item] = items;
    if (item === undefined) throw new Error('Expected an item');
    return item;
}

it('requires autonomy in version 2 and forbids it in version 1', () => {
    expect(() => new ReportBundleBuilder(sampleView)).not.toThrow();
    expect(() => new ReportBundleBuilder({ ...report, schemaVersion: 2 })).toThrow('version');
    expect(() => new ReportBundleBuilder({ ...sampleView, schemaVersion: 1 })).toThrow('version');
    expect(rebuild({ status: 'Paused' })).toThrow('Inconsistent run status');
});
it('rejects autonomy records from another run or service', () => {
    const { interventions, resources } = autonomy;
    for (const scope of [{ runId: 'other' }, { serviceId: 'other' }]) {
        expect(rebuild({ interventions: [{ ...first(interventions), ...scope }] })).toThrow(
            'Invalid record scope'
        );
        expect(rebuild({ resources: [{ ...first(resources), ...scope }] })).toThrow(
            'Invalid record scope'
        );
    }
});
it('rejects derived results that point to absent records', () => {
    const { insight } = sampleView;
    if (!insight) throw new Error('Expected insight');
    const { visuals, live, conditions, entities, designs, routes } = insight;
    const change = (patch: Partial<typeof insight>) => () =>
        new ReportBundleBuilder({ ...sampleView, insight: { ...insight, ...patch } });
    const rule = first(conditions);
    const lose = (patch: object) =>
        change({ conditions: [{ ...rule, trials: [{ ...first(rule.trials), ...patch }] }] });
    const shape = first(visuals);
    const entity = first(entities);
    const operation = { ...first(entity.operations), featureId: 'absent' };
    const step = { ...first(first(routes).steps), stateId: 'absent' };
    const cases = {
        state: [
            change({ visuals: [{ ...shape, stateId: 'absent' }] }),
            change({ live: [{ ...first(live), stateIds: ['absent'] }] }),
            change({ designs: [{ ...first(designs), stateIds: ['absent'] }] }),
            change({ routes: [{ ...first(routes), steps: [step] }] }),
            lose({ stateIds: ['absent'] }),
        ],
        attempt: [
            change({ visuals: [{ ...shape, attemptIds: ['absent'] }] }),
            lose({ attemptIds: ['absent'] }),
        ],
        evidence: [
            change({ visuals: [{ ...shape, evidenceIds: ['absent'] }] }),
            change({ entities: [{ ...entity, evidenceIds: ['absent'] }] }),
            lose({ evidenceIds: ['absent'] }),
        ],
        feature: [
            change({ visuals: [{ ...shape, featureId: 'absent' }] }),
            change({ conditions: [{ ...rule, featureId: 'absent' }] }),
            change({ entities: [{ ...entity, operations: [operation] }] }),
            change({ routes: [{ ...first(routes), featureId: 'absent' }] }),
        ],
    };
    expect(change({})).not.toThrow();
    for (const [kind, attempts] of Object.entries(cases))
        for (const attempt of attempts) expect(attempt, kind).toThrow(kind);
});
const claim = (patch: Parameters<typeof withSource>[0]) => () =>
    new ReportBundleBuilder(withSource(patch));
it('rejects findings about the code that point to absent records', () => {
    const { links, candidates, conflicts, premises } = source;
    const [link, candidate] = [first(links), first(candidates)];
    const [conflict, premise] = [first(conflicts), first(premises)];
    const cases = {
        // The analysis itself has to be a source, not a snapshot of a page.
        source: [claim({ evidenceId: 'absent' }), claim({ evidenceId: 'e-tasks' })],
        fact: [
            claim({ links: [{ ...link, factId: 'absent' }] }),
            claim({ links: [{ ...link, via: 'absent' }] }),
            claim({ candidates: [{ ...candidate, factId: 'absent' }] }),
            claim({ catalog: { ...source.catalog, facts: [] } }),
        ],
        feature: [
            claim({ links: [{ ...link, featureId: 'absent' }] }),
            claim({ premises: [{ ...premise, featureId: 'absent' }] }),
            claim({ unmatched: ['absent'] }),
        ],
        state: [claim({ conflicts: [{ ...conflict, stateIds: ['absent'] }] })],
        evidence: [claim({ conflicts: [{ ...conflict, evidenceIds: ['absent'] }] })],
        condition: [claim({ premises: [{ ...premise, conditionId: 'absent' }] })],
        observed: [claim({ candidates: [{ ...candidate, factId: link.factId }] })],
    };
    expect(claim({})).not.toThrow();
    for (const [kind, attempts] of Object.entries(cases))
        for (const attempt of attempts) expect(attempt, kind).toThrow(kind);
});
it('rejects autonomy records that point to absent states, attempts, evidence or records', () => {
    const { requirements, experiments, hypotheses, plans, recoveries } = autonomy;
    const resource = first(autonomy.resources);
    const request = first(autonomy.interventions);
    const plan = first(plans);
    const recovery = first(recoveries);
    const absent = { stateId: 'absent' };
    const evidenceIds = ['absent'];
    const lost = { role: 'member', stateId: 'absent', path: [] };
    const step = { actionId: 'save', from: 'absent', to: 'tasks', effect: 'ui' } as const;
    const marker = { type: 'marker', marker: null } as const;
    const withResource = (change: Partial<ResourceRecord>) =>
        rebuild({ resources: [{ ...resource, ...change }, ...autonomy.resources.slice(1)] });
    const cases = {
        state: [
            rebuild({ requirements: [{ ...first(requirements), ...absent }] }),
            rebuild({ experiments: [{ ...first(experiments), ...absent }] }),
            rebuild({ hypotheses: [{ ...first(hypotheses), ...absent }] }),
            rebuild({ plans: [{ ...plan, steps: [{ ...first(plan.steps), ...absent }] }] }),
            rebuild({
                interventions: [{ ...request, affected: [{ ...absent, actionId: 'login' }] }],
                requirements: [],
            }),
            rebuild({
                interventions: [
                    {
                        ...request,
                        condition: { type: 'control', location: lost, actionId: 'login' },
                    },
                ],
                requirements: [],
            }),
            withResource({ location: lost }),
            withResource({ location: { role: 'member', stateId: 'tasks', path: [step] } }),
        ],
        attempt: [
            rebuild({ unresolvedWrites: ['absent'] }),
            rebuild({ experiments: [{ ...first(experiments), attemptId: 'absent' }] }),
            rebuild({
                recoveries: [
                    {
                        ...recovery,
                        reconciled: [{ ...first(recovery.reconciled), attemptId: 'absent' }],
                    },
                ],
            }),
            rebuild({
                interventions: [
                    { ...request, condition: { ...marker, attemptId: 'absent', locations: [] } },
                ],
                requirements: [],
            }),
            withResource({ attemptId: 'absent' }),
            withResource({ cleanup: { ...resource.cleanup, attemptIds: ['absent'] } }),
        ],
        evidence: [
            rebuild({ requirements: [{ ...first(requirements), evidenceIds }] }),
            rebuild({ experiments: [{ ...first(experiments), evidenceIds }] }),
            rebuild({ hypotheses: [{ ...first(hypotheses), evidenceIds }] }),
            withResource({ evidenceIds }),
        ],
        resource: [
            withResource({ dependsOn: ['absent'] }),
            rebuild({ requirements: [{ ...first(requirements), resourceId: 'absent' }] }),
        ],
        intervention: [
            rebuild({ requirements: [{ ...first(requirements), requestId: 'absent' }] }),
        ],
        requirement: [rebuild({ plans: [{ ...plan, requires: ['absent'] }] })],
    };
    for (const [subject, builds] of Object.entries(cases))
        for (const [index, build] of builds.entries())
            expect(build, subject + ' ' + String(index)).toThrow(`Missing ${subject} reference`);
});
it('rejects records whose links would be ambiguous', () => {
    const { interventions, requirements, resources, plans } = autonomy;
    for (const [subject, build] of [
        ['intervention', rebuild({ interventions: [...interventions, first(interventions)] })],
        ['requirement', rebuild({ requirements: [...requirements, first(requirements)] })],
        ['resource', rebuild({ resources: [...resources, first(resources)] })],
        ['plan', rebuild({ plans: [...plans, first(plans)] })],
    ] as const)
        expect(build).toThrow(`Duplicate ${subject} ID`);
});
it('refuses to publish records that carry anything beyond the contract, such as a cookie', () => {
    const session = { ...first(autonomy.sessions), cookies: 'sid=1' };
    const request = { ...first(autonomy.interventions), password: 'x' };
    const attempt = { ...first(sampleView.attempts), storageState: '{}' };
    expect(rebuild({ sessions: [session] })).toThrow('cookies');
    expect(rebuild({ interventions: [request], requirements: [] })).toThrow('password');
    expect(() => new ReportBundleBuilder({ ...sampleView, attempts: [attempt] })).toThrow(
        'storageState'
    );
});

it('exports version 2 with every autonomy record and version 1 without any', () => {
    const renderer = new ReportBundleRenderer();
    const [current, page] = renderer.render(sampleView, ['json', 'html']);
    const [older, olderPage] = renderer.render(report, ['json', 'html']);
    expect(JSON.parse(current?.content ?? '')).toEqual(sampleView);
    expect(older?.content).toBe(JSON.stringify(reportSchema.parse(report), null, 2));
    expect(JSON.parse(older?.content ?? '')).toEqual(report);
    expect(older?.content).not.toContain('autonomy');
    expect(page?.content).toContain('data-section="interventions"');
    expect(page?.content).toContain('시도 63 / 3000회');
    expect(page?.content).toContain('전체 경과 1시간 35분');
    expect(olderPage?.content).toContain('활성 시간 미수집');
    expect(olderPage?.content).toContain('행동 한도 1회를 모두 사용해 멈췄습니다.');
    expect(olderPage?.content).not.toContain('data-section="');
});
it('explains each status without claiming more than was recorded', () => {
    const withStatus = (status: AutonomyView['status'], change: Partial<ReportView['run']> = {}) =>
        page({
            ...sampleView,
            run: {
                ...sampleView.run,
                ...change,
                lifecycle: { status, activeMs: 1000, activeSince: null, resumes: 0 },
            },
            autonomy: { ...autonomy, status },
        });
    expect(withStatus('Waiting')).toContain('남은 경로가 모두 사용자 처리를 기다립니다.');
    expect(withStatus('Paused')).toContain('일시정지한 실행입니다.');
    expect(withStatus('Running')).toContain('종료 기록이 없습니다.');
    expect(withStatus('Finished', { stopReason: 'Exhausted' })).toContain(
        '실행할 수 있는 후보를 모두 확인했습니다.'
    );
    expect(withStatus('Finished')).toContain('종료 사유가 기록되지 않았습니다.');
    const { lifecycle, startedAt } = sampleView.run;
    if (!lifecycle) throw new Error('Expected lifecycle');
    const running: ReportView = {
        ...sampleView,
        durationMs: 10 * 60_000,
        run: {
            ...sampleView.run,
            lifecycle: {
                ...lifecycle,
                status: 'Running',
                activeMs: 60_000,
                activeSince: startedAt + 8 * 60_000,
            },
        },
        autonomy: { ...autonomy, status: 'Running' },
    };
    expect(page(running)).toContain('<b>3분</b>');
});
const page = (view: ReportView): string =>
    first(new ReportBundleRenderer().render(view, ['html'])).content;
it('names the hosts whose design files a page was missing, and what that cost', () => {
    const [state, ...others] = sampleView.states;
    const [attempt, ...later] = sampleView.attempts;
    if (!state || !attempt) throw new Error('Expected records');
    const outside = [
        { host: 'code.example', kind: 'script', loaded: false },
        { host: 'fonts.example', kind: 'font', loaded: true },
        { host: '<b>cdn.example', kind: 'style', loaded: false },
    ] as const;
    const seen = { ...state, observation: { ...state.observation, outside } };
    const covered = { ...attempt, status: 'Unknown', reason: 'target-covered' } as const;
    const shown = page({
        ...sampleView,
        scope: { ...sampleView.scope, liveChanges: true },
        states: [seen, ...others],
        attempts: [covered, ...later],
    });
    expect(shown).toContain('사용함 · fonts.example (글꼴)');
    expect(shown).toContain('막음 · &lt;b&gt;cdn.example (스타일)');
    expect(shown).toContain('누르지 못한 시도 1회');
    expect(shown).toContain('막음 · code.example (스크립트)');
    expect(shown).toContain('--script-host로 허용할 수 있음');
    expect(shown).toContain('데이터 변경 허용, 결제와 삭제만 확인');
    expect(page(sampleView)).not.toContain('다른 도메인의 파일');
});
it('keeps elapsed time apart from active time even if the duration counts active time only', () => {
    const { lifecycle, startedAt } = sampleView.run;
    const recovery = { ...first(autonomy.recoveries), at: startedAt + 95 * 60_000 };
    const view: ReportView = {
        ...sampleView,
        durationMs: lifecycle?.activeMs ?? 0,
        autonomy: { ...autonomy, recoveries: [recovery] },
    };
    const page = first(new ReportBundleRenderer().render(view, ['html'])).content;
    expect(page).toContain('<b>8분 12초</b><small>전체 경과 1시간 35분</small>');
});
it('has Korean words for every reason of the engine and keeps unknown codes', () => {
    const words = new ReportLabels();
    const codes = [
        'login-required',
        'mfa-required',
        'forbidden',
        'ownership-unconfirmed',
        'awaiting-request',
        'awaiting-data',
        'write-frozen',
        'marker-used',
        'leased',
        'plan-blocked',
        'stale-lease',
        'interrupted',
        'not-dispatched',
        'reconciled',
        'cleanup',
        'login-declined',
    ];
    for (const code of codes) expect(words.reason(code)).toMatch(/[가-힣]/u);
    expect(words.reason('something-new')).toBe('something-new');
    expect(words.reason('permission-delete')).toBe('승인 필요 · delete');
    expect(words.doubt('Reserved')).toContain('실행한 행동으로 세지 않습니다');
    expect(words.doubt('Dispatching')).toContain('알 수 없습니다');
    expect(words.doubt('Observed')).toBe('');
});
it('keeps hostile text in every free text field inert', () => {
    const { view, fields } = poison(sampleView);
    expect(fields).toBeGreaterThan(60);
    const [json, html] = new ReportBundleRenderer().render(view, ['json', 'html']);
    expect(JSON.parse(json?.content ?? '')).toEqual(view);
    const page = html?.content ?? '';
    expect(page).not.toContain('<img');
    // Six blocks of data and the code. Page text must not close any of them.
    expect(page.match(/<\/script>/gu)).toHaveLength(7);
    const data = /id="report-data">([\s\S]+?)<\/script>/u.exec(page)?.[1];
    expect(JSON.parse(data ?? '')).toEqual(view);
    expect(data).not.toContain(hostile);
});
it('says on the first page why a run did not see everything', () => {
    const { lifecycle, ...run } = sampleView.run;
    expect(lifecycle).toBeDefined();
    const lead = (stopReason: ReportView['run']['stopReason']) => {
        const view = { ...shopView, run: { ...run, stopReason } };
        const [page] = new ReportBundleRenderer().render(view, ['html']);
        return /<p class="lead">(.*?)<\/p>/su.exec(page?.content ?? '')?.[1] ?? '';
    };
    expect(lead('Failed')).toContain('오류로 멈췄습니다');
    expect(lead('RateLimited')).toContain('요청이 너무 많다고 응답해');
    expect(lead('ActionLimit')).toContain('모두 사용해 멈췄습니다');
    expect(lead('Cancelled')).toContain('그때까지의 결과만');
    expect(lead('Exhausted')).toMatch(/둘러봤습니다\. 1가지는 아직 눌러 보지 못했습니다\.$/u);
});
it('names a missing limit instead of printing the number that stands for it', () => {
    const { run, scope } = sampleView;
    const limits = {
        ...run.limits,
        maxActions: UNLIMITED,
        maxDurationMs: UNLIMITED,
        maxAi: UNLIMITED,
    };
    const view = { ...sampleView, run: { ...run, limits }, scope: { ...scope, ai: true } };
    const [page] = new ReportBundleRenderer().render(view, ['html']);
    const shown = (page?.content ?? '').replaceAll(/<script[\s\S]*?<\/script>/gu, '');
    expect(shown).toContain('한도 없음');
    expect(shown).not.toContain(String(UNLIMITED));
});

it('LOGIN-WINDOW-04 still reads a login that an earlier version made with Skydive', () => {
    const [current] = sampleView.autonomy?.sessions ?? [];
    const session = sessionSchema.parse({ ...current, method: 'skydive' });
    expect(new ReportLabels().methods[session.method]).toBe('Skydive 로그인 지원');
});
