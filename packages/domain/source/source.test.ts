import { describe, expect, it } from 'vitest';
import {
    sourceViewSchema,
    type ActionSpec,
    type ConditionRule,
    type FeatureRecord,
    type Need,
    type Observation,
    type ReportView,
    type SourceCatalog,
    type SourceFact,
    type UIState,
} from '@ade/contracts';
import { deriveSource, ideasFrom } from './index.js';

const origin = 'https://example.com';
const place = { file: 'src/pages.tsx', line: 3, symbol: 'Page' };
function control(id: string, name: string, patch: Partial<ActionSpec> = {}): ActionSpec {
    const plain = { disabled: false, ambiguous: false, sensitive: false };
    return { id, name, kind: 'click', role: 'button', context: '', ...plain, ...patch };
}
function option(id: string, name: string, label: string, selected = false): ActionSpec {
    return control(id, name, { kind: 'select', role: 'combobox', option: label, selected });
}
function field(id: string, name: string, patch: Partial<ActionSpec> = {}): ActionSpec {
    return control(id, name, { kind: 'fill', role: 'textbox', filled: false, ...patch });
}
function screen(
    id: string,
    template: string,
    actions: readonly ActionSpec[],
    seen: Partial<Observation> = {}
): UIState {
    const plain = { title: '', dialogs: [], headings: [], summary: '', stable: true, network: [] };
    return {
        id,
        template,
        instances: [origin + template],
        evidenceIds: ['e-' + id],
        path: [],
        observation: { url: origin + template, revision: 'r-' + id, actions, ...plain, ...seen },
    };
}
/** One feature for each control and page, like the map of a run without forms. */
function featuresOf(states: readonly UIState[]): readonly FeatureRecord[] {
    const found = new Map<string, FeatureRecord & { stateIds: string[] }>();
    for (const { id: stateId, template, observation } of states)
        for (const { id: actionId, name } of observation.actions) {
            const id = ('f' + template + '-' + actionId).replaceAll(/[^\w-]/gu, '_');
            const known = found.get(id);
            if (known) known.stateIds.push(stateId);
            else
                found.set(id, {
                    id,
                    name,
                    description: '',
                    category: '',
                    context: '',
                    aliases: [],
                    actionIds: [actionId],
                    stateIds: [stateId],
                    levels: ['Discovered'],
                    confidence: 1,
                    verdict: 'UNCHECKED',
                    preconditions: [],
                    inputs: [],
                    constraints: [],
                    expectedEffects: [],
                    observedEffects: [],
                    sideEffects: [],
                    evidenceIds: [],
                    claims: [],
                    paths: [],
                    checks: [],
                });
        }
    return [...found.values()];
}
type Move = readonly [from: string, actionId: string, to: string];
function view(
    states: readonly UIState[],
    moves: readonly Move[] = [],
    conditions: readonly ConditionRule[] = []
): ReportView {
    const limits = { maxActions: 9, maxAi: 0, maxDepth: 9, maxDurationMs: 9, stagnation: 9 };
    return {
        schemaVersion: 1,
        revision: 1,
        serviceId: 'svc',
        runId: 'run',
        url: origin,
        profile: 'test',
        strategy: 'mixed',
        scope: {
            serviceId: 'svc',
            origin,
            role: 'guest',
            isolated: false,
            allow: ['read'],
            environment: 'unknown',
            ai: false,
            screenshots: false,
            policyVersion: 2,
        },
        run: {
            version: 1,
            serviceId: 'svc',
            runId: 'run',
            seq: 1,
            used: 1,
            aiCalls: 0,
            stagnant: 0,
            startedAt: 0,
            stopReason: 'Exhausted',
            limits: { ...limits, workers: 1 },
        },
        durationMs: 1,
        partial: false,
        diagnostics: [],
        features: featuresOf(states),
        relations: [],
        states,
        transitions: moves.map(([from, actionId, to], index) => ({
            id: 't' + String(index),
            from,
            to,
            actionId,
            attemptId: 'a' + String(index),
            effect: 'changed',
            evidenceIds: [],
        })),
        attempts: [],
        evidence: [],
        scenarios: [],
        pending: [],
        discoveries: [],
        insight: { visuals: [], live: [], conditions, entities: [], designs: [], routes: [] },
    };
}

type ControlFact = Extract<SourceFact, { kind: 'control' }>;
function button(id: string, name: string | null, patch: Partial<ControlFact> = {}): ControlFact {
    return {
        id,
        kind: 'control',
        place,
        role: 'button',
        name,
        pages: ['/plans'],
        region: [],
        shown: [],
        enabled: [],
        opens: null,
        calls: [],
        rules: [],
        ...patch,
    };
}
function route(
    path: string,
    patch: Partial<Extract<SourceFact, { kind: 'route' }>> = {}
): SourceFact {
    const id = ('r' + path).replaceAll(/[^\w-]/gu, '_');
    return { id, kind: 'route', place, path, needs: [], linked: true, ...patch };
}
function need(kind: Need['kind'], name: string, patch: Partial<Need> = {}): Need {
    return { kind, name, value: null, negated: false, ...patch };
}
const endpoint = (id: string, path: string): SourceFact => ({
    id,
    kind: 'endpoint',
    place,
    method: 'GET',
    path,
    needs: [],
    rules: [],
    effects: [],
});
function catalog(facts: readonly SourceFact[], rest: Partial<SourceCatalog> = {}): SourceCatalog {
    return {
        version: 1,
        analyzer: 'test',
        project: null,
        revision: null,
        dirty: false,
        build: { revision: null, relation: 'unknown' },
        analyzedAt: 1,
        files: { read: 1, skipped: 0, unsupported: 0 },
        warnings: [],
        facts,
        changes: [],
        ...rest,
    };
}
function derive(run: ReportView, facts: readonly SourceFact[], rest?: Partial<SourceCatalog>) {
    return sourceViewSchema.parse(deriveSource(run, catalog(facts, rest), 'e-source'));
}

describe('links', () => {
    it('joins page, name and role', () => {
        const run = view([
            screen('s1', '/plans', [
                control('save', '저장'),
                control('go', '저장', { role: 'link' }),
            ]),
        ]);
        const { links } = derive(run, [route('/plans'), button('c1', '저장')]);
        expect(links).toEqual([
            {
                featureId: 'f_plans-save',
                factId: 'c1',
                status: 'Linked',
                basis: ['page', 'name', 'role'],
                via: null,
            },
        ]);
    });
    it('never joins a control of another page', () => {
        const run = view([screen('s1', '/notes', [control('save', '저장')])]);
        const facts = [route('/plans'), route('/notes'), button('c1', '저장')];
        const { links, unmatched } = derive(run, facts);
        expect(links).toEqual([]);
        expect(unmatched).toEqual(['f_notes-save']);
    });
    it('prefers the literal page over one with a parameter', () => {
        const run = view([
            screen('s1', '/plans/new', [control('save', '저장')]),
            screen('s2', '/plans/:id', [control('save', '저장')]),
        ]);
        const facts = [
            route('/plans/new'),
            route('/plans/:planId'),
            button('c1', '저장', { pages: ['/plans/new'] }),
            button('c2', '저장', { pages: ['/plans/:planId'] }),
        ];
        const { links } = derive(run, facts);
        expect(links.map(({ featureId, factId }) => [featureId, factId])).toEqual([
            ['f_plans_new-save', 'c1'],
            ['f_plans__id-save', 'c2'],
        ]);
    });
    it('takes a page that is known by name before one that takes any address', () => {
        const run = view([screen('s1', '/plans', [control('save', '저장')])]);
        const facts = [
            route('/*'),
            route('/plans'),
            button('c1', '저장', { pages: ['/*'] }),
            button('c2', '저장', { pages: ['/plans'] }),
        ];
        const { links } = derive(run, facts);
        expect(links.map(({ factId }) => factId)).toEqual(['c2']);
    });
    it('reads the page of a service that routes by the hash', () => {
        const run = view([screen('s1', '/app#/plans', [control('save', '저장')])]);
        expect(derive(run, [route('/plans'), button('c1', '저장')]).links).toHaveLength(1);
    });
    it('tells equal names apart by their region', () => {
        const run = view([
            screen('s1', '/plans', [
                control('one', '저장', { context: 'section 일정' }),
                control('two', '저장', { context: 'section 예산' }),
            ]),
        ]);
        const facts = [
            route('/plans'),
            button('c1', '저장', { region: ['일정'] }),
            button('c2', '저장', { region: ['예산'] }),
        ];
        const { links } = derive(run, facts);
        expect(links.map(({ featureId, factId, status }) => [featureId, factId, status])).toEqual([
            ['f_plans-one', 'c1', 'Linked'],
            ['f_plans-two', 'c2', 'Linked'],
        ]);
    });
    it('keeps equally good matches apart instead of choosing one', () => {
        const run = view([screen('s1', '/plans', [control('save', '저장')])]);
        const facts = [route('/plans'), button('c1', '저장'), button('c2', '저장')];
        const { links, candidates } = derive(run, facts);
        expect(links.map(({ factId, status }) => [factId, status])).toEqual([
            ['c1', 'Ambiguous'],
            ['c2', 'Ambiguous'],
        ]);
        expect(candidates).toEqual([]);
    });
    it('accepts computed parts of a name but prefers the literal one', () => {
        const run = view([
            screen('s1', '/plans', [control('a', '봄 여행 삭제'), control('b', '모두 삭제')]),
        ]);
        const facts = [route('/plans'), button('c1', '{} 삭제'), button('c2', '모두 삭제')];
        const { links } = derive(run, facts);
        expect(links.map(({ featureId, factId }) => [featureId, factId])).toEqual([
            ['f_plans-a', 'c1'],
            ['f_plans-b', 'c2'],
        ]);
    });
    it('does not take a name without any literal part for a match', () => {
        const run = view([screen('s1', '/plans', [control('a', '봄 여행')])]);
        const { links } = derive(run, [route('/plans'), button('c1', '{}'), button('c2', null)]);
        expect(links).toEqual([]);
    });
    it('follows a control to its route, endpoint, table and test', () => {
        const run = view([screen('s1', '/plans', [control('save', '저장')])]);
        const facts: SourceFact[] = [
            route('/plans'),
            route('/done'),
            button('c1', '저장', {
                opens: '/done',
                calls: [{ method: 'POST', path: '/api/plans/{}' }],
            }),
            {
                id: 'api',
                kind: 'endpoint',
                place,
                method: 'POST',
                path: '/api/plans/:id',
                needs: [],
                rules: [],
                effects: [{ entity: 'plan', effect: 'update' }],
            },
            { id: 'plan', kind: 'entity', place, name: 'plan', fields: [] },
            {
                id: 'spec',
                kind: 'test',
                place,
                title: '저장한다',
                status: 'active',
                pages: ['/plans'],
                names: ['저장'],
            },
        ];
        const { links } = derive(run, facts);
        expect(links.map(({ factId, basis, via }) => [factId, basis, via])).toEqual([
            ['c1', ['page', 'name', 'role'], null],
            ['r_done', ['target'], 'c1'],
            ['api', ['reference'], 'c1'],
            ['spec', ['reference'], 'c1'],
            ['plan', ['reference'], 'c1'],
        ]);
    });
});

describe('candidates', () => {
    const run = view([screen('s1', '/plans', [control('save', '저장')])]);
    it('says why a page or a control was not seen', () => {
        const admin = need('role', 'admin');
        const facts = [
            route('/plans'),
            route('/later'),
            route('/secret', { linked: false }),
            route('/admin', { needs: [admin] }),
            button('c1', '저장'),
            button('c2', '내보내기'),
            button('c3', '승인', { shown: [admin] }),
            button('c4', '정리', { pages: ['/admin'] }),
            button('c5', '비우기', { pages: ['/secret'] }),
            button('c6', '인쇄', { pages: ['/later'] }),
        ];
        expect(derive(run, facts).candidates).toEqual([
            { factId: 'r_later', reason: 'unvisited', needs: [] },
            { factId: 'r_secret', reason: 'hidden', needs: [] },
            { factId: 'r_admin', reason: 'needs', needs: [admin] },
            { factId: 'c2', reason: 'unseen', needs: [] },
            { factId: 'c3', reason: 'needs', needs: [admin] },
            { factId: 'c4', reason: 'needs', needs: [admin] },
            { factId: 'c5', reason: 'hidden', needs: [] },
            { factId: 'c6', reason: 'unvisited', needs: [] },
        ]);
    });
    it('lists an endpoint only when no control calls it', () => {
        const calls = [{ method: 'GET', path: '/api/one' }];
        const facts = [
            route('/plans'),
            button('c1', '저장', { calls }),
            endpoint('one', '/api/one'),
            endpoint('two', '/api/two'),
        ];
        expect(derive(run, facts).candidates).toEqual([
            { factId: 'two', reason: 'hidden', needs: [] },
        ]);
    });
});

describe('conflicts', () => {
    const changes = [{ file: place.file, commit: 'abc', at: 1, sinceBuild: true }];
    it('keeps a link that leads elsewhere, and says whether the file has changed', () => {
        const go = control('go', '안내', { role: 'link', href: origin + '/old' });
        const run = view([screen('s1', '/plans', [go])]);
        const facts = [route('/plans'), button('c1', '안내', { role: 'link', opens: '/new' })];
        const { conflicts, links } = derive(run, facts, { changes });
        expect(links).toHaveLength(1);
        expect(conflicts).toMatchObject([
            {
                kind: 'target',
                source: '/new',
                observed: '/old',
                changed: true,
                stateIds: ['s1'],
                evidenceIds: ['e-s1'],
            },
        ]);
    });
    it('judges a button by where it led', () => {
        const states = [
            screen('s1', '/plans', [control('go', '다음')]),
            screen('s2', '/plans/7', []),
            screen('s3', '/other', []),
        ];
        const facts = [route('/plans'), button('c1', '다음', { opens: '/plans/{}' })];
        const led = (to: string) => derive(view(states, [['s1', 'go', to]]), facts).conflicts;
        expect(led('s1')).toEqual([]);
        expect(led('s2')).toEqual([]);
        expect(led('s3')).toMatchObject([{ kind: 'target', observed: '/other', changed: null }]);
    });
    it('compares limits of a field', () => {
        const title = field('title', '제목', { constraints: ['required=', 'maxlength=30'] });
        const run = view([screen('s1', '/plans', [title])]);
        const rules = ['required', 'maxlength=40', 'minlength=2'];
        const facts = [route('/plans'), button('c1', '제목', { role: 'textbox', rules })];
        const { conflicts } = derive(run, facts);
        expect(conflicts.map(({ source, observed }) => [source, observed])).toEqual([
            ['maxlength=40', 'maxlength=30'],
            ['minlength=2', 'minlength 없음'],
        ]);
    });
    it('reports a guarded control only when nobody was certainly signed in', () => {
        const session = need('session', 'user');
        const facts = [route('/plans', { needs: [session] }), button('c1', '저장')];
        const seen = (kind?: 'anonymous' | 'signed-in') => {
            const access = kind === undefined ? {} : { access: { kind } };
            const run = view([screen('s1', '/plans', [control('save', '저장')], access)]);
            return derive(run, facts).conflicts;
        };
        expect(seen('anonymous')).toMatchObject([{ kind: 'access', factId: 'r_plans' }]);
        expect(seen('signed-in')).toEqual([]);
        expect(seen()).toEqual([]);
    });
    it('reports a control that is there although another one with the same right is not', () => {
        const staff = need('role', 'staff');
        const history = button('c1', '점검 기록', { shown: [staff] });
        const states = [screen('s1', '/plans', [control('history', '점검 기록')])];
        const among = (...facts: SourceFact[]) =>
            derive(view(states), [route('/plans'), history, ...facts]).conflicts;
        expect(among(button('c2', '재고 관리', { shown: [staff] }))).toMatchObject([
            {
                kind: 'access',
                factId: 'c1',
                observed: '같은 조건의 ‘재고 관리’ 컨트롤은 보이지 않음',
                stateIds: ['s1'],
            },
        ]);
        // Each of these can be missing for a reason of its own.
        expect(among()).toEqual([]);
        expect(among(button('c2', '재고 관리', { shown: [need('role', 'owner')] }))).toEqual([]);
        expect(among(button('c2', '재고 관리', { shown: [staff, need('data', 'items')] }))).toEqual(
            []
        );
        expect(among(button('c2', '재고 관리', { shown: [staff], pages: ['/stock'] }))).toEqual([]);
        expect(among(button('c2', '{} 관리', { shown: [staff] }))).toEqual([]);
        // Something on the page has no counterpart. It may be the control in question.
        const stock = control('stock', '재고');
        const unclear = view([screen('s1', '/plans', [control('history', '점검 기록'), stock])]);
        const listed = button('c2', '재고 관리', { shown: [staff] });
        expect(derive(unclear, [route('/plans'), history, listed]).conflicts).toEqual([]);
        // It was seen, so the visitor has the right.
        const both = screen('s2', '/plans', [control('stock', '재고 관리')]);
        const facts = [route('/plans'), history, button('c2', '재고 관리', { shown: [staff] })];
        expect(derive(view([...states, both]), facts).conflicts).toEqual([]);
    });
});

const plans = (group: boolean) => [
    option('p1', '요금제', '개인', !group),
    option('p2', '요금제', '단체', group),
];
const tick = (checked: boolean) =>
    control('agree', '약관 동의', { role: 'checkbox', ...(checked ? { checked } : {}) });
const send = (disabled: boolean) => control('send', '신청', { disabled });
const rule = (factors: ConditionRule['factors']): ConditionRule => ({
    id: 'rule',
    actionId: 'send',
    featureId: null,
    name: '신청',
    template: '/plans',
    role: 'guest',
    otherwise: 'disabled',
    factors,
    status: 'Supported',
    reproduced: true,
    trials: [],
});

describe('premises', () => {
    const needs = [need('setting', '요금제', { value: '단체' }), need('setting', '약관 동의')];
    const states = [
        screen('s0', '/plans', [...plans(false), tick(false), send(true)]),
        screen('s1', '/plans', [...plans(true), tick(true), send(false)]),
    ];
    const facts = [route('/plans'), button('c1', '신청', { enabled: needs })];
    const group = { actionId: 'p2', name: '요금제', kind: 'selected', value: '단체' } as const;
    const agree = { actionId: 'agree', name: '약관 동의', kind: 'checked', value: null } as const;

    it('stays open until an experiment has decided', () => {
        const { premises, conflicts } = derive(view(states), facts);
        expect(premises).toMatchObject([{ status: 'Proposed', needs, featureId: 'f_plans-send' }]);
        expect(conflicts).toEqual([]);
    });
    it('is supported by a rule with the same settings', () => {
        const { premises } = derive(view(states, [], [rule([group, agree])]), facts);
        expect(premises).toMatchObject([{ status: 'Supported', conditionId: 'rule' }]);
    });
    it('is refuted by a rule with other settings', () => {
        const found = derive(view(states, [], [rule([agree])]), facts);
        expect(found.premises).toMatchObject([{ status: 'Refuted', conditionId: 'rule' }]);
        expect(found.conflicts).toMatchObject([
            {
                kind: 'condition',
                source: '요금제: 단체 + 약관 동의',
                observed: '필요한 설정: 약관 동의',
            },
        ]);
    });
    it('is refuted when the control works without a setting', () => {
        const free = screen('s2', '/plans', [...plans(false), tick(true), send(false)]);
        const found = derive(view([...states, free]), facts);
        expect(found.premises).toMatchObject([{ status: 'Refuted', conditionId: null }]);
        expect(found.conflicts).toMatchObject([{ kind: 'condition', stateIds: ['s2'] }]);
        // The rule that the run has found for the control is named as well.
        const known = derive(view([...states, free], [], [rule([agree])]), facts);
        expect(known.premises).toMatchObject([{ status: 'Refuted', conditionId: 'rule' }]);
    });
    it('does not blame a rule that the analysis has not fully understood', () => {
        const vague = [...needs, need('unknown', 'form.ready')];
        const partly = [route('/plans'), button('c1', '신청', { enabled: vague })];
        const { premises } = derive(view(states, [], [rule([agree])]), partly);
        expect(premises).toMatchObject([{ status: 'Proposed' }]);
    });
    it('does not expect an experiment with a setting that was there from the start', () => {
        const preset = [
            screen('s0', '/plans', [...plans(true), tick(false), send(true)]),
            screen('s1', '/plans', [...plans(true), tick(true), send(false)]),
        ];
        const { premises } = derive(view(preset, [], [rule([agree])]), facts);
        expect(premises).toMatchObject([{ status: 'Supported' }]);
    });

    it('proposes the combination once, from the untouched page', () => {
        const [untouched, done] = states;
        const ideas = ideasFrom(catalog(facts), [untouched!]);
        expect(ideas).toEqual([
            {
                goal: '코드가 요구하는 조건 확인: 요금제: 단체 + 약관 동의',
                actionIds: ['p2', 'agree'],
                stateId: 's0',
            },
        ]);
        expect(ideasFrom(catalog(facts), [untouched!, done!])).toEqual([]);
    });
    it('accepts any of several options or fields that the code names', () => {
        const either = [
            need('setting', '요금제', { value: '없는 요금제 | 단체' }),
            need('setting', '약관 동의'),
        ];
        const facts = [route('/plans'), button('c1', '신청', { enabled: either })];
        const [untouched, done] = states;
        const ideas = ideasFrom(catalog(facts), [untouched!]);
        expect(ideas.map(({ actionIds }) => actionIds)).toEqual([['p2', 'agree']]);
        expect(ideasFrom(catalog(facts), [untouched!, done!])).toEqual([]);
    });
    it('proposes nothing for a single setting, another page or a setting that is not offered', () => {
        const [untouched] = states;
        const single = button('c1', '신청', { enabled: [needs[0]!] });
        expect(ideasFrom(catalog([route('/plans'), single]), [untouched!])).toEqual([]);
        const elsewhere = screen('s0', '/notes', untouched!.observation.actions);
        expect(ideasFrom(catalog([...facts, route('/notes')]), [elsewhere])).toEqual([]);
        const partly = screen('s0', '/plans', [tick(false), send(true)]);
        expect(ideasFrom(catalog(facts), [partly])).toEqual([]);
    });
});

it('leaves the run as it was', () => {
    const run = view([screen('s1', '/plans', [control('save', '저장')])]);
    const before = structuredClone(run);
    derive(run, [route('/plans'), button('c1', '저장', { shown: [need('role', 'admin')] })]);
    expect(run).toEqual(before);
});
