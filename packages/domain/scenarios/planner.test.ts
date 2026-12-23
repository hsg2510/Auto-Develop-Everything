import { describe, expect, it } from 'vitest';
import {
    planSchema,
    type ActionSpec,
    type FeatureRecord,
    type PlanRecord,
    type UIState,
} from '@ade/contracts';
import {
    expectedEffect,
    findRequirements,
    formsOf,
    hypothesesFor,
    markerFor,
    planScenarios,
    type PlanningInput,
} from './index.js';
import { control, edge, field, screen } from './testing/state.js';

const marker = markerFor('run', 1);
const base: PlanningInput = {
    runId: 'run',
    role: 'member',
    states: [],
    transitions: [],
    features: [],
    proposals: [],
    owned: [],
};
function plans(input: Partial<PlanningInput>): readonly PlanRecord[] {
    const result = planScenarios({ ...base, ...input });
    for (const plan of result) expect(planSchema.safeParse(plan).success).toBe(true);
    return result;
}
function ids(input: Partial<PlanningInput>): string[][] {
    return plans(input).map((plan) => plan.steps.map((step) => step.actionId));
}

const context = 'dialog 새 작업 / form 새 작업';
const title = field('title', '제목', { context, constraints: ['required=', 'maxlength=30'] });
const memo = field('memo', '메모', { context, fieldType: 'textarea' });
const save = control('save', '저장', { context, submit: true, disabled: true });
const form = screen('form', [title, memo, save, control('close', '닫기', { context })]);

function pick(id: string, name: string, option: string, selected = false): ActionSpec {
    return control(id, name, { context, kind: 'select', role: 'combobox', option, selected });
}

describe('completing a form', () => {
    it('fills every enabled field before the submit', () => {
        const [plan, ...rest] = plans({
            states: [form],
            transitions: [edge('form', 'title', 'typed')],
        });
        expect(rest).toEqual([]);
        expect(plan).toMatchObject({
            origin: 'rule',
            role: 'member',
            status: 'Planned',
            cursor: 0,
            goal: '필요한 값을 채우고 ‘저장’ 결과 확인',
            steps: [
                { actionId: 'title', stateId: 'form', effect: 'input' },
                { actionId: 'memo', stateId: 'typed', effect: 'input' },
                { actionId: 'save', stateId: null, effect: 'update' },
            ],
        });
    });
    it('names the goal after the known feature', () => {
        const feature: FeatureRecord = {
            id: 'f',
            name: '작업 만들기',
            description: '',
            category: '',
            context: '',
            aliases: [],
            actionIds: ['save'],
            stateIds: [],
            levels: [],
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
        };
        expect(plans({ states: [form], features: [feature] })[0]?.goal).toContain('작업 만들기');
    });
    it('keeps the same plan while typing creates new states', () => {
        const first = plans({ states: [form] });
        const typed = screen('typed', [{ ...title, filled: true }, memo, save]);
        const ready = screen('ready', [
            { ...title, filled: true },
            { ...memo, filled: true },
            { ...save, disabled: false },
        ]);
        const later = plans({
            states: [form, typed, ready],
            transitions: [edge('form', 'title', 'typed'), edge('typed', 'memo', 'ready')],
        });
        expect(later.map(({ id }) => id)).toEqual(first.map(({ id }) => id));
        // A submit from the completed form already answered the question.
        const done = { states: [form, typed, ready], transitions: [edge('ready', 'save', 'list')] };
        expect(plans(done)).toEqual([]);
        // An early submit with empty fields did not.
        expect(plans({ ...done, transitions: [edge('form', 'save', 'form')] })).toHaveLength(1);
    });
    it('finds a dialog once although several pages offer it', () => {
        const other = { ...form, id: 'elsewhere', template: '/other' };
        expect(plans({ states: [form, other] })).toHaveLength(1);
    });
    it('separates unlabelled forms of different pages', () => {
        const actions = [
            field('t', '제목', { context: 'form' }),
            control('s', '저장', { context: 'form' }),
        ];
        const other = { ...screen('b', actions), template: '/other' };
        expect(plans({ states: [screen('a', actions), other] })).toHaveLength(2);
    });
    it('picks one real option per select and leaves a preselected one', () => {
        const enabled = { ...save, disabled: false };
        const state = screen('s', [
            pick('p0', '프로젝트', '선택하세요', true),
            pick('p1', '프로젝트', '웹'),
            pick('p2', '프로젝트', '앱'),
            pick('k0', '종류', '기본', true),
            pick('k1', '종류', '긴급'),
            enabled,
        ]);
        expect(ids({ states: [state] })).toEqual([['p1', 'save']]);
        expect(plans({ states: [state] })[0]?.steps[0]?.name).toBe('프로젝트: 웹');
    });
    it('works without a form element and skips disabled or optional overflow fields', () => {
        const plainForm = [
            field('name', '이름'),
            field('off', '코드', { disabled: true }),
            control('add', '추가'),
        ];
        expect(ids({ states: [screen('s', plainForm)] })).toEqual([['name', 'add']]);
        const many = Array.from({ length: 14 }, (_, i) =>
            field('f' + String(i), '값 ' + String(i), {
                context,
                constraints: i > 10 ? ['required='] : [],
            })
        );
        const [steps = []] = ids({ states: [screen('s', [...many, save])] });
        expect(steps).toHaveLength(12);
        expect(steps.slice(-4)).toEqual(['f11', 'f12', 'f13', 'save']);
        const required = many.map((item) => ({ ...item, constraints: ['required='] }));
        expect(ids({ states: [screen('s', [...required, save])] })).toEqual([]);
    });
    it.each<[string, ActionSpec[]]>([
        ['credentials', [title, field('pw', '[private]', { context, sensitive: true }), save]],
        ['an ambiguous field', [{ ...title, ambiguous: true }, save]],
        ['a sensitive submit', [title, { ...save, sensitive: true }]],
        ['an ambiguous submit', [title, { ...save, ambiguous: true }]],
        ['a payment', [title, { ...save, name: '결제하기' }]],
        ['a login', [title, { ...save, name: '로그인' }]],
        ['a deletion', [title, { ...save, name: '모두 삭제' }]],
        ['no submit', [title]],
        ['no field', [save]],
    ])('makes no plan with %s', (_, actions) => {
        expect(plans({ states: [screen('s', actions)] })).toEqual([]);
    });
});

function inline(region: string): ActionSpec[] {
    return [field('t', '제목', { context: region }), control('s', '저장', { context: region })];
}

describe('using an owned record', () => {
    const row = 'section 작업 / row ' + marker;
    const finish = control('done', '완료', { context: row });
    const list = screen('list', [
        finish,
        control('open', marker, { context: row, role: 'link', href: 'https://example.com/t/1' }),
        control('remove', '삭제', { context: row }),
        control('other', '완료', { context: 'section 작업 / row 고객 자료' }),
        control('near', '완료', { context: 'section 작업 / row ' + marker + 'b' }),
        control('off', '보관', { context: row, disabled: true }),
        control('share', '공유', { context: row }),
        control('vague', '이동', { context: row, ambiguous: true }),
    ]);
    it('tries the row controls but leaves other records, deletions and sharing alone', () => {
        expect(ids({ states: [list], owned: [marker] })).toEqual([['done'], ['open']]);
        expect(plans({ states: [list], owned: [marker] })[0]).toMatchObject({
            goal: '직접 만든 ' + marker + ' 항목에서 ‘완료’ 확인',
            steps: [{ stateId: 'list', effect: 'update' }],
        });
        expect(ids({ states: [list] })).toEqual([]);
    });
    it('tries a control once, not once per record', () => {
        const second = markerFor('run', 2);
        const twin = control('done2', '완료', { context: 'section 작업 / row ' + second });
        const states = [screen('list', [finish, twin])];
        expect(ids({ states, owned: [marker, second] })).toEqual([['done']]);
        const transitions = [edge('list', 'done', 'after')];
        expect(ids({ states, owned: [marker, second], transitions })).toEqual([]);
    });
    it('fills forms of owned rows only', () => {
        const mine = screen('s', inline('row ' + marker));
        expect(ids({ states: [mine], owned: [marker] })).toEqual([['t', 's']]);
        expect(ids({ states: [screen('s', inline('row 고객'))], owned: [marker] })).toEqual([]);
    });
});

const off = control('export', '내보내기', { disabled: true });
function pair(patch: Partial<ActionSpec>): UIState[] {
    return [
        screen('before', [{ ...off, ...patch }]),
        screen('after', [{ ...off, ...patch, disabled: false }]),
    ];
}

describe('revisiting a control', () => {
    const before = screen('before', [off]);
    const after = screen('after', [{ ...off, disabled: false }]);
    it('returns once the condition holds and until it was tried', () => {
        expect(plans({ states: [before, after] })).toMatchObject([
            { origin: 'observed', steps: [{ actionId: 'export', stateId: 'after' }] },
        ]);
        expect(plans({ states: [after, before] })).toEqual([]);
        expect(plans({ states: [before] })).toEqual([]);
        const transitions = [edge('after', 'export', 'result')];
        expect(plans({ states: [before, after], transitions })).toEqual([]);
    });
    it('leaves deletions and records of other people alone', () => {
        expect(plans({ states: pair({ name: '비우기' }) })).toEqual([]);
        expect(plans({ states: pair({ name: '수정', context: 'row 고객' }) })).toEqual([]);
        expect(plans({ states: pair({ sensitive: true }) })).toEqual([]);
    });
});

describe('model proposals', () => {
    const state = screen('home', [
        control('open', '열기'),
        control('later', '적용', { disabled: true }),
        control('secret', '토큰', { sensitive: true }),
        control('twice', '항목', { ambiguous: true }),
        control('mine', '수정', { context: 'row 고객' }),
        control('wipe', '삭제'),
    ]);
    const propose = (actionIds: string[], goal = '목록을 열고 적용한다', stateId = 'home') =>
        plans({ states: [state], proposals: [{ goal, actionIds, stateId }] });
    it('keeps the order of a proposal whose controls all exist', () => {
        expect(propose(['open', 'later'])).toMatchObject([
            {
                origin: 'model',
                goal: '목록을 열고 적용한다',
                steps: [
                    { actionId: 'open', stateId: 'home' },
                    { actionId: 'later', stateId: null },
                ],
            },
        ]);
    });
    it.each<[string, string[], string?, string?]>([
        ['an unknown control', ['open', 'gone']],
        ['a disabled first step', ['later', 'open']],
        ['a repeated control', ['open', 'open']],
        ['a sensitive control', ['open', 'secret']],
        ['an ambiguous control', ['open', 'twice']],
        ['a record of someone else', ['open', 'mine']],
        ['a deletion', ['open', 'wipe']],
        ['no steps', []],
        ['no goal', ['open'], ' '],
        ['an unknown screen', ['open'], 'x', 'gone'],
    ])('refuses %s', (_, actionIds, goal, stateId) => {
        expect(propose(actionIds, goal, stateId)).toEqual([]);
    });
    describe('across screens', () => {
        const link = (id: string) =>
            control(id, id, { role: 'link', href: 'https://example.test/' + id });
        const start = screen('start', [link('guide'), link('news'), control('open', '열기')]);
        const guide = screen('guide', [link('news'), control('hours', '운영 시간')]);
        const other = screen('other', [link('guide')]);
        const states = [start, guide, other];
        const across = (actionIds: string[], transitions = [edge('start', 'guide', 'guide')]) =>
            plans({
                states,
                transitions,
                proposals: [{ goal: '운영 시간을 확인한다', actionIds, stateId: 'start' }],
            });
        it('continues with a control of the page behind a known link', () => {
            expect(across(['guide', 'hours'])).toMatchObject([
                {
                    origin: 'model',
                    steps: [
                        { actionId: 'guide', stateId: 'start' },
                        { actionId: 'hours', stateId: 'guide' },
                    ],
                },
            ]);
        });
        it('knows a link that was followed from another page', () => {
            const [plan] = across(['guide', 'hours'], [edge('other', 'guide', 'guide')]);
            expect(plan?.steps.map(({ stateId }) => stateId)).toEqual(['start', 'guide']);
        });
        it('is not confused by what another role found behind the same link', () => {
            const theirs = { ...guide, id: 'theirs', role: 'admin' };
            const [plan] = plans({
                states: [...states, { ...start, id: 'hall', role: 'admin' }, theirs],
                transitions: [edge('other', 'guide', 'guide'), edge('hall', 'guide', 'theirs')],
                proposals: [
                    {
                        goal: '운영 시간을 확인한다',
                        actionIds: ['guide', 'hours'],
                        stateId: 'start',
                    },
                ],
            });
            expect(plan?.steps.map(({ stateId }) => stateId)).toEqual(['start', 'guide']);
        });
        it('drops steps that the page behind the link does not offer', () => {
            expect(across(['guide', 'open'])).toEqual([]);
            expect(across(['guide', 'news'])).toHaveLength(1);
        });
        it('makes one plan for all variants of a page', () => {
            const variant = { ...start, id: 'variant' };
            const proposal = { goal: '운영 시간을 확인한다', actionIds: ['guide', 'hours'] };
            const made = plans({
                states: [...states, variant],
                transitions: [edge('start', 'guide', 'guide')],
                proposals: [
                    { ...proposal, stateId: 'start' },
                    { ...proposal, stateId: 'variant' },
                ],
            });
            expect(made.map(({ steps }) => steps[0]?.stateId)).toEqual(['start']);
        });
        it('waits until the page behind the link is known', () => {
            expect(across(['news', 'open'])).toEqual([]);
            expect(across(['open', 'news'])).toHaveLength(1);
        });
    });
    it('does not repeat a plan that a rule already made', () => {
        const proposals = [
            { goal: '작업 추가', actionIds: ['title', 'memo', 'save'], stateId: 'form' },
        ];
        expect(plans({ states: [form], proposals })).toMatchObject([{ origin: 'rule' }]);
    });
});

const premise = (actionIds: string[]) => ({ goal: '조건 확인', actionIds, stateId: 'home' });
describe('what the code asks for', () => {
    const state = screen('home', [
        pick('kind', '종류', '단체'),
        field('seats', '인원'),
        control('secret', '토큰', { sensitive: true }),
        control('wipe', '삭제'),
    ]);
    const propose = (actionIds: string[], experiments = true) =>
        plans({ states: [state], premises: [premise(actionIds)], experiments }).filter(
            ({ origin }) => origin === 'source'
        );
    it('is tried like an experiment of the exploration', () => {
        expect(propose(['kind', 'seats'])).toMatchObject([
            { goal: '조건 확인', steps: [{ actionId: 'kind' }, { actionId: 'seats' }] },
        ]);
        expect(propose(['kind', 'seats'], false)).toEqual([]);
    });
    it('never justifies a step that would not be allowed otherwise', () => {
        expect(propose(['kind', 'secret'])).toEqual([]);
        expect(propose(['kind', 'wipe'])).toEqual([]);
        expect(propose(['kind', 'gone'])).toEqual([]);
    });
    it('is left out when another rule already plans the same', () => {
        const same = premise(['kind', 'seats']);
        const both = { states: [state], proposals: [same], premises: [same], experiments: true };
        expect(plans(both).filter(({ goal }) => goal === '조건 확인')).toMatchObject([
            { origin: 'model' },
        ]);
    });
});

describe('plan selection', () => {
    const buttons = Array.from({ length: 20 }, (_, i) =>
        control('b' + String(i), '보기 ' + String(i))
    );
    const state = screen('s', buttons);
    const proposals = buttons.map(({ id }) => ({ goal: id, actionIds: [id], stateId: 's' }));
    it('returns a bounded number and continues after the known plans', () => {
        const first = plans({ states: [state], proposals });
        expect(first).toHaveLength(12);
        const known = first.map(({ id }) => id);
        const second = plans({ states: [state], proposals, known });
        expect(second).toHaveLength(8);
        expect(second.some(({ id }) => known.includes(id))).toBe(false);
    });
    it('leaves out goals that would send the same change again', () => {
        const input = { states: [form], transitions: [edge('form', 'save', 'form')] };
        expect(ids(input)).toContainEqual(['title', 'memo', 'save']);
        expect(ids({ ...input, sent: ['save'] }).flat()).not.toContain('save');
    });
    it('prefers unexplored results and depends on run and role', () => {
        const transitions = buttons.slice(0, 18).map(({ id }) => edge('s', id, 's'));
        const [one, two] = plans({ states: [state], proposals, transitions });
        expect([one?.goal, two?.goal]).toEqual(['b18', 'b19']);
        const own = plans({ states: [form] })[0]?.id;
        expect(plans({ states: [form], runId: 'other' })[0]?.id).not.toBe(own);
        expect(plans({ states: [form], role: 'admin' })[0]?.id).not.toBe(own);
    });
    it('uses only settled screens of the same session role', () => {
        const signed = { ...form, id: 'signed', role: 'member' };
        expect(plans({ states: [form, signed] })[0]?.steps[0]?.stateId).toBe('signed');
        expect(plans({ states: [form, signed], role: 'guest' })[0]?.steps[0]?.stateId).toBe('form');
        const { observation } = form;
        expect(
            plans({ states: [{ ...form, observation: { ...observation, stable: false } }] })
        ).toEqual([]);
        const access = { kind: 'login-required' as const };
        expect(plans({ states: [{ ...form, observation: { ...observation, access } }] })).toEqual(
            []
        );
    });
});

it.each<[Partial<ActionSpec>, string]>([
    [{ name: '저장' }, 'update'],
    [{ name: '새 작업' }, 'create'],
    [{ name: 'Add task' }, 'create'],
    [{ name: 'Remove' }, 'delete'],
    [{ name: '검색', submit: true }, 'ui'],
    [{ name: 'Sign in' }, 'external'],
    [{ name: 'Assign input', kind: 'fill' }, 'input'],
    [{ name: '작업', href: 'https://example.com/tasks' }, 'read'],
    [{ name: '세부', expanded: false }, 'ui'],
    [{ name: '보관' }, 'unknown'],
    [{ name: '보관', kind: 'hover' }, 'ui'],
    [{ name: '보관', sensitive: true }, 'external'],
])('expects an effect for %o', (patch, effect) => {
    expect(expectedEffect(control('x', '', patch))).toBe(effect);
});
it('groups fields with the controls that submit them', () => {
    expect(formsOf(form)).toMatchObject([
        {
            key: context,
            fields: [
                { name: '제목', required: true, complete: false },
                { name: '메모', required: false, complete: false },
            ],
            submits: [{ id: 'save' }],
        },
    ]);
    const invalid = screen('s', [{ ...title, filled: true, invalid: true }, save]);
    expect(formsOf(invalid)[0]?.fields[0]?.complete).toBe(false);
});

describe('domain hypotheses', () => {
    it('states one unproven rule per declared constraint', () => {
        const quantity = field('qty', '수량', {
            context,
            fieldType: 'number',
            constraints: ['min=1', 'max=[private]', 'step=5', 'unknown=1'],
        });
        const found = hypothesesFor(screen('s', [title, quantity, save]));
        expect(found.map(({ entity, rule, actionId }) => [entity, actionId, rule])).toEqual([
            ['작업', 'title', '제목: 필수 값 (required)'],
            ['작업', 'title', '제목: 30자 이하 (maxlength=30)'],
            ['작업', 'qty', '수량: 1 이상 (min=1)'],
            ['작업', 'qty', '수량: 5 단위 (step=5)'],
        ]);
        expect(found[0]).toMatchObject({
            origin: 'rule',
            status: 'Proposed',
            evidenceIds: ['e-s'],
        });
        const later = hypothesesFor(screen('later', [{ ...title, filled: true }, quantity, save]));
        expect(later.map(({ id }) => id)).toEqual(found.map(({ id }) => id));
    });
    it.each<[string, Partial<ActionSpec>, string[], string | undefined]>([
        ['form Edit project', {}, [], 'project'],
        ['form task-form', {}, [], 'task'],
        ['form', { name: 'Create member' }, [], 'member'],
        ['form', {}, ['작업 목록'], '작업'],
        ['form', {}, ['설정'], undefined],
        ['form', {}, [], undefined],
        ['form 로그인', {}, [], undefined],
    ])('names the entity of %s', (region, submit, headings, entity) => {
        const actions = [
            { ...title, context: region },
            { ...save, context: region, ...submit },
        ];
        const found = hypothesesFor(screen('s', actions, { headings }));
        expect(found[0]?.entity).toBe(entity);
    });
    it('says nothing about sensitive fields or login walls', () => {
        expect(hypothesesFor(screen('s', [{ ...title, sensitive: true }, save]))).toEqual([]);
        const access = { kind: 'login-required' as const };
        expect(hypothesesFor(screen('s', [title, save], { access }))).toEqual([]);
    });
});

function submits(...actions: ActionSpec[]): string[] {
    return formsOf(screen('s', actions)).flatMap((form) => form.submits.map(({ id }) => id));
}

describe('fields outside a form element', () => {
    const search = field('q', '검색', { fieldType: 'search', role: 'searchbox' });
    const opener = control('new', '새 작업');
    it('does not take an unrelated button for the submit of a search box', () => {
        expect(submits(search, opener, control('add', '작업 추가'))).toEqual([]);
        expect(submits(field('t', '할 일'), opener, control('add', '추가'))).toEqual(['add']);
        // Two candidates leave open which one belongs to the field.
        const save = control('save', '저장');
        expect(submits(field('t', '할 일'), control('add', '추가'), save)).toEqual([]);
        const inside = { context: 'dialog 새 작업' };
        const done = control('done', '완료', { ...inside, checked: false });
        expect(submits(field('t', '제목', inside), done, control('ok', '저장', inside))).toEqual([
            'ok',
        ]);
        expect(plans({ states: [screen('s', [search, opener])] })).toEqual([]);
    });
    it('still explains and revisits such a button', () => {
        const waiting = screen('s', [search, { ...opener, disabled: true }], {
            notices: ['먼저 프로젝트를 만들어 주세요'],
        });
        expect(findRequirements(waiting, 'member')).toMatchObject([{ actionId: 'new' }]);
        expect(ids({ states: [waiting, screen('ready', [search, opener])] })).toEqual([['new']]);
    });
});

it('sends a form to other people only where lasting changes are accepted', () => {
    const place = { context: 'form 상담' };
    const topic = field('topic', '제목', { ...place, constraints: ['required='] });
    const send = control('send', '문의 전송', { ...place, submit: true });
    const pay = control('pay', '결제하고 전송', { ...place, submit: true });
    const states = [screen('ask', [topic, send])];
    expect(ids({ states })).toEqual([]);
    expect(ids({ states, live: true })).toContainEqual(['topic', 'send']);
    // Paying is never part of a plan. The user is asked about that control alone.
    expect(ids({ states: [screen('order', [topic, pay])], live: true })).toEqual([]);
});
