import { describe, expect, it } from 'vitest';
import type { ActionSpec, Effect, Observation, Scope } from '@ade/contracts';
import { ExecutionPolicy, type OwnershipView } from './index.js';

const mine = 'ade-abcdef-1';
const foreign = 'ade-zzzzzz-1';
const ownership: OwnershipView = { owns: (item) => item === mine, markers: () => [mine] };
const scope: Scope = {
    serviceId: 'svc',
    origin: 'https://app.test',
    environment: 'sandbox',
    role: 'member',
    isolated: true,
    allow: ['read', 'ui', 'input', 'create', 'update', 'delete', 'unknown'],
    ai: false,
    screenshots: false,
    policyVersion: 2,
};
const action = (patch: Partial<ActionSpec>): ActionSpec => ({
    id: 'a',
    kind: 'click',
    name: 'Delete',
    role: 'button',
    context: 'section Projects',
    disabled: false,
    ambiguous: false,
    sensitive: false,
    ...patch,
});
function observe(spec: ActionSpec, patch: Partial<Observation> = {}): Observation {
    return {
        url: scope.origin + '/projects',
        title: '',
        revision: 'r',
        actions: [spec],
        dialogs: [],
        headings: [],
        summary: '',
        stable: true,
        network: [],
        ...patch,
    };
}
interface Setup {
    readonly scope?: Partial<Scope>;
    readonly screen?: Partial<Observation>;
    readonly view?: OwnershipView | null;
}
function decide(patch: Partial<ActionSpec>, setup: Setup = {}): string {
    const spec = action(patch);
    const view = setup.view === undefined ? ownership : setup.view;
    const target = { ...scope, ...setup.scope };
    const policy = view ? new ExecutionPolicy(target, view) : new ExecutionPolicy(target);
    const decision = policy.evaluate(spec, observe(spec, setup.screen));
    if (decision.kind !== 'Allow') return decision.reason;
    return 'Allow ' + decision.effect + (decision.withoutWrite === true ? ' without write' : '');
}
const unconfirmed = 'ownership-unconfirmed';

describe('ownership of a record row', () => {
    const changes: [string, Partial<ActionSpec>, Effect][] = [
        ['update', { name: '수정' }, 'update'],
        ['delete', { name: '삭제' }, 'delete'],
        ['checkbox', { name: 'Done', role: 'checkbox', checked: false }, 'update'],
        ['unticked checkbox', { name: 'Done', role: 'checkbox' }, 'update'],
        ['unknown effect', { name: '별표' }, 'unknown'],
    ];
    it.each(changes)('requires proof for %s', (_name, patch, effect) => {
        for (const region of ['row', 'tr', 'li', 'listitem', 'article']) {
            const context = 'section Projects / ' + region + ' ';
            expect(decide({ ...patch, context: context + mine })).toBe('Allow ' + effect);
            for (const label of ['Payroll', foreign, mine + ' of ' + foreign, ''])
                expect(decide({ ...patch, context: (context + label).trim() })).toBe(unconfirmed);
            expect(decide({ ...patch, context: context + mine }, { view: null })).toBe(unconfirmed);
        }
    });
    it('reads the marker as a whole word', () => {
        for (const label of [mine + '2', mine + '-old', 'x' + mine, mine.toUpperCase()])
            expect(decide({ context: 'row ' + label })).toBe(unconfirmed);
        for (const label of [`"${mine}"`, mine + ', 3 tasks', `[${mine}] Draft`, `작업 ${mine}을`])
            expect(decide({ context: 'row ' + label })).toBe('Allow delete');
    });
    it('accepts no proof from outside the row', () => {
        const screen = { headings: [mine], dialogs: [mine] };
        const context = `article ${mine} / row Payroll`;
        expect(decide({ context }, { screen })).toBe(unconfirmed);
    });
    it('still sees the row when its label contains the region separator', () => {
        for (const name of ['Edit', 'Delete'])
            expect(decide({ name, context: 'section A / row Sales / Payroll' })).toBe(unconfirmed);
        expect(decide({ context: `row Sales / ${mine}` })).toBe('Allow delete');
    });
    it('leaves reading, creating and typing to the general rules', () => {
        const context = 'row Payroll';
        expect(decide({ name: 'Open', context })).toBe('Allow ui');
        expect(decide({ name: 'Add task', context })).toBe('Allow create');
        expect(decide({ name: 'Title', kind: 'fill', context })).toBe('Allow input');
    });
});

describe('ownership of a deletion outside a row', () => {
    it('accepts the context, a dialog title or a heading', () => {
        expect(decide({})).toBe(unconfirmed);
        expect(decide({ context: 'dialog Delete ' + mine })).toBe('Allow delete');
        expect(decide({}, { screen: { dialogs: [`Delete ${mine}?`] } })).toBe('Allow delete');
        const dialogs = [`${mine}을(를) 삭제할까요?`];
        expect(decide({}, { screen: { dialogs } })).toBe('Allow delete');
        expect(decide({}, { screen: { headings: ['Projects', mine] } })).toBe('Allow delete');
        expect(decide({}, { screen: { headings: [mine] }, view: null })).toBe(unconfirmed);
    });
    it('lets the closest text decide', () => {
        const headings = [mine];
        expect(decide({ context: 'dialog ' + foreign }, { screen: { headings } })).toBe(
            unconfirmed
        );
        expect(decide({}, { screen: { headings, dialogs: [foreign] } })).toBe(unconfirmed);
        expect(decide({}, { screen: { headings, dialogs: ['Are you sure?'] } })).toBe(
            'Allow delete'
        );
        expect(decide({}, { screen: { headings: [mine, foreign] } })).toBe(unconfirmed);
    });
});

it('refuses every change of a box outside of a record, ticked or not', () => {
    for (const role of ['checkbox', 'switch', 'radio', 'menuitemcheckbox', 'menuitemradio'])
        for (const state of [{}, { checked: false }, { checked: true }])
            expect(decide({ name: 'Night', role, ...state })).toBe('Allow update without write');
    const readOnly = { scope: { allow: ['read', 'ui', 'input', 'unknown'] as const } };
    expect(decide({ name: 'Night', role: 'checkbox' }, readOnly)).toBe('permission-update');
});
it('does not let a heading vouch for one of several equal controls', () => {
    const spec = action({});
    const screen = { headings: [mine] };
    const twin = action({ id: 'b' });
    const list = { ...screen, actions: [spec, twin] };
    expect(decide({}, { screen })).toBe('Allow delete');
    expect(decide({}, { screen: list })).toBe(unconfirmed);
    // Cards whose labels the observation could not read look like sections of one page.
    const other = action({ id: 'b', context: 'section project-42' });
    expect(decide({}, { screen: { ...screen, actions: [spec, other] } })).toBe(unconfirmed);
    const reading = action({ id: 'b', name: 'Open', context: 'section Members' });
    expect(decide({}, { screen: { ...screen, actions: [spec, reading] } })).toBe('Allow delete');
});
it('lets a dialog vouch for the controls inside it', () => {
    const context = 'dialog Confirmation';
    const inside = [action({ context }), action({ context, id: 'b' })];
    const dialogs = [`Delete ${mine}?`];
    expect(decide({ context }, { screen: { actions: inside, dialogs } })).toBe('Allow delete');
    const behind = [action({}), action({ id: 'b' })];
    expect(decide({}, { screen: { actions: behind, dialogs } })).toBe(unconfirmed);
});
it('does not let an outer region vouch for one inside it', () => {
    const context = `section ${mine} / section Payroll`;
    const twin = action({ id: 'b', context: `section ${mine}` });
    expect(decide({ context }, { screen: { actions: [action({ context }), twin] } })).toBe(
        unconfirmed
    );
    expect(decide({ context: `section ${mine} / form Settings` })).toBe('Allow delete');
});

describe('ownership of an update outside a row', () => {
    const edit = { name: 'Complete' };
    it('writes only to a record that is proven to be its own', () => {
        const unwritten = 'Allow update without write';
        expect(decide(edit)).toBe(unwritten);
        expect(decide(edit, { screen: { headings: ['Payroll'] } })).toBe(unwritten);
        expect(decide(edit, { screen: { dialogs: ['Archive Payroll?'] } })).toBe(unwritten);
        expect(decide({ ...edit, context: 'row Payroll / form Task' })).toBe(unwritten);
        expect(decide(edit, { view: null })).toBe(unwritten);
        expect(decide({ ...edit, context: 'section ' + mine })).toBe('Allow update');
        expect(decide({ ...edit, context: `row ${mine} / form Task` })).toBe('Allow update');
        expect(decide(edit, { screen: { headings: [mine] } })).toBe('Allow update');
        expect(decide(edit, { scope: { policyVersion: 1 } })).toBe('Allow update');
    });
});

describe('order and versions', () => {
    const context = 'row Payroll';
    it('reports the more basic obstacle first', () => {
        expect(decide({ context }, { scope: { isolated: false } })).toBe('isolation-required');
        expect(decide({ context }, { scope: { allow: ['read'] } })).toBe('permission-delete');
        expect(decide({ context, disabled: true })).toBe('disabled');
        expect(decide({ context, sensitive: true })).toBe('external-or-sensitive');
    });
    it('keeps version 1 decisions, with or without an ownership view', () => {
        for (const view of [null, ownership])
            for (const patch of [{ context }, {}, { name: '별표', context }])
                expect(decide(patch, { scope: { policyVersion: 1 }, view })).toMatch(/^Allow/u);
    });
    it('grants ownership no power over a denied effect', () => {
        expect(decide({ name: 'Share', context: 'row ' + mine })).toBe('external-or-sensitive');
    });
});

describe('login entries', () => {
    it.each([1, 2] as const)('never dispatches one under policy version %i', (policyVersion) => {
        const labels = [
            '로그인',
            'Google로 로그인',
            'Log in',
            'Login',
            'Sign in',
            'SIGN-IN with SSO',
        ];
        for (const name of labels)
            expect(decide({ name }, { scope: { policyVersion } })).toBe('external-or-sensitive');
        const link = { name: '내 계정', role: 'link', href: scope.origin + '/login' };
        expect(decide(link, { scope: { policyVersion } })).toBe('external-or-sensitive');
    });
    it('does not mistake similar words for one', () => {
        for (const name of ['Open catalog index', 'View design insights', '보기 블로그인기글'])
            expect(decide({ name, expanded: false })).toBe('Allow ui');
        expect(decide({ name: '로그인 기록', expanded: false })).toBe('Allow ui');
        expect(decide({ name: 'Login history', expanded: false })).toBe('Allow ui');
    });
});

describe('drawn shapes', () => {
    const visual = {
        surface: 'c_1',
        kind: 'shape',
        area: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
        point: { x: 0.2, y: 0.2 },
        tone: '#cc4444',
        view: { width: 1280, height: 720, scale: 1 },
    } as const;
    it('are unknown, whatever the picture is called', () => {
        for (const name of ['파란 도형', 'Open details', 'Delete chart'])
            expect(decide({ name, context: 'canvas ' + name, visual })).toBe('Allow unknown');
    });
    it('need an isolated sandbox and the permission for unknown effects', () => {
        const allow = ['read', 'ui', 'input', 'update'] as const;
        expect(decide({ visual }, { scope: { allow: [...allow] } })).toBe('permission-unknown');
        expect(decide({ visual }, { scope: { isolated: false } })).toBe('isolation-required');
        expect(decide({ visual }, { scope: { environment: 'staging' } })).toBe(
            'isolation-required'
        );
        expect(decide({ visual, sensitive: true })).toBe('external-or-sensitive');
    });
});

describe('a real service whose data may be changed', () => {
    const live = { isolated: false, environment: 'production', liveChanges: true } as const;
    const link = (path: string) => ({ role: 'link', href: scope.origin + path });
    const judge = (patch: Partial<ActionSpec>, screen: Partial<Observation> = {}) =>
        decide(patch, { scope: live, screen });

    it.each<[string, Partial<ActionSpec>, string]>([
        ['a request', { name: '상담 신청' }, 'Allow create'],
        ['a message', { name: '문의 보내기' }, 'Allow create'],
        ['a submitted form', { name: '확인', submit: true }, 'Allow update'],
        ['a search', { name: '검색', submit: true }, 'Allow update without write'],
        ['a setting', { name: '알림 변경' }, 'Allow update without write'],
        ['a button nobody can judge', { name: '좋아요' }, 'Allow unknown without write'],
        ['a view', { name: '더보기' }, 'Allow ui without write'],
        [
            'a question about money',
            { name: '환불이 되나요?', role: 'disclosure' },
            'Allow ui without write',
        ],
        ['a link named after a change', { name: '확인하고 신청', ...link('/36') }, 'Allow read'],
        [
            'a link that runs a script',
            { name: '찜', ...link('/projects') },
            'Allow unknown without write',
        ],
        [
            'a logo named after the page',
            { name: '스스로 설명하는 아이 만들기', ...link('/projects') },
            'Allow create without write',
        ],
        ['a link about paying', { name: '결제 안내', ...link('/guide') }, 'Allow read'],
    ])('uses %s', (_name, patch, expected) => {
        expect(judge(patch)).toBe(expected);
    });
    it.each<[string, Partial<ActionSpec>, Partial<Observation>]>([
        ['a button that buys', { name: '구매하기' }, {}],
        ['a button that orders', { name: 'Order now' }, {}],
        ['a button that places an order', { name: 'Place your order' }, {}],
        ['a link to the payment page', { name: '다음', ...link('/checkout/4') }, {}],
        ['a link that runs a payment script', { name: '결제하기', ...link('/projects') }, {}],
        ['a mere OK in a payment form', { name: '확인', context: 'form 결제' }, {}],
        ['a mere OK on a payment page', { name: '확인' }, { url: scope.origin + '/payment' }],
    ])('asks before %s', (_name, patch, screen) => {
        expect(judge(patch, screen)).toBe('payment-confirmation');
    });
    it.each<[string, Partial<ActionSpec>, string]>([
        ['signing out', { name: '로그아웃' }, 'external-or-sensitive'],
        ['leaving the service', { name: '회원 탈퇴' }, 'external-or-sensitive'],
        [
            'private fields',
            { name: '연락처', kind: 'fill', sensitive: true },
            'external-or-sensitive',
        ],
        ['records of others', { name: '삭제' }, 'ownership-unconfirmed'],
        ['other services', { name: '이동', href: 'https://other.test/' }, 'outside-origin'],
    ])('still refuses %s', (_name, patch, expected) => {
        expect(judge(patch)).toBe(expected);
    });
    describe('a form without the password it asks for', () => {
        const blank = { needsPassword: true } as const;
        it.each<[string, Partial<ActionSpec>]>([
            ['a button', { name: '등록' }],
            ['Enter in a field', { name: '작성자', kind: 'press', key: 'Enter', submit: true }],
            ['a submit button of any name', { name: '올리기', submit: true }],
            ['a payment that nobody has to be asked about', { name: '결제하기' }],
        ])('LOGIN-WALL-06 is not sent by %s', (_name, patch) => {
            expect(judge({ ...patch, ...blank })).toBe('password-needed');
        });
        it('LOGIN-WALL-06 is not sent by what was agreed to or turned out to send it', () => {
            const history = { consented: () => true, writes: () => true };
            const policy = new ExecutionPolicy({ ...scope, ...live }, ownership, history);
            for (const name of ['좋아요', '결제하기']) {
                const spec = action({ name, ...blank });
                expect(policy.evaluate(spec, observe(spec))).toMatchObject({
                    kind: 'Deny',
                    reason: 'password-needed',
                });
            }
        });
        it('LOGIN-WALL-07 can still be looked at, filled and sent where nothing lasts', () => {
            expect(judge({ name: '닫기', ...blank })).toBe('Allow ui without write');
            expect(judge({ name: '좋아요', ...blank })).toBe('Allow unknown without write');
            expect(judge({ name: '작성자', kind: 'fill', ...blank })).toBe('Allow input');
            expect(judge({ name: '등록' })).toBe('Allow create');
            expect(decide({ name: '등록', ...blank })).toBe('Allow create');
        });
    });
    it('allows the change of a control only after it was seen to ask for one', () => {
        const spec = action({ name: '좋아요' });
        const history = { consented: () => false, writes: (id: string) => id === spec.id };
        const policy = new ExecutionPolicy({ ...scope, ...live }, ownership, history);
        expect(policy.evaluate(spec, observe(spec))).toEqual({ kind: 'Allow', effect: 'update' });
    });
    it('uses a payment only on the screen that was agreed to', () => {
        const spec = action({ name: '구매하기' });
        const agreed = scope.origin + '/goods/1';
        const history = {
            consented: (_id: string, { url }: Observation) => url === agreed,
            writes: () => false,
        };
        const policy = new ExecutionPolicy({ ...scope, ...live }, ownership, history);
        expect(policy.evaluate(spec, observe(spec, { url: agreed }))).toEqual({
            kind: 'Allow',
            effect: 'update',
            payment: true,
        });
        const elsewhere = policy.evaluate(spec, observe(spec, { url: scope.origin + '/goods/2' }));
        expect(elsewhere).toMatchObject({ kind: 'Ask', reason: 'payment-confirmation' });
    });
    it('takes a link to its own page for what its name says', () => {
        const usual = { isolated: false, environment: 'production' } as const;
        const own = { role: 'link', href: scope.origin + '/projects' };
        const elsewhere = { role: 'link', href: scope.origin + '/guide' };
        expect(decide({ name: '저장', ...own }, { scope: usual })).toBe('isolation-required');
        expect(decide({ name: '저장', ...elsewhere }, { scope: usual })).toBe('Allow read');
        expect(decide({ name: '안내', ...own }, { scope: usual })).toBe('Allow read');
    });
    it('opens what a visitor has ordered without that permission, but orders nothing', () => {
        const usual = { isolated: false, environment: 'production' } as const;
        const at = (patch: Partial<ActionSpec>) => decide(patch, { scope: usual });
        for (const name of ['주문 조회', '주문내역', '구매 내역'])
            expect(at({ name, ...link('/mypage') })).toBe('Allow read');
        for (const name of ['주문', '주문하기', '구매하기', '주문 결제'])
            expect(at({ name, ...link('/mypage') })).toBe('external-or-sensitive');
        // A button does not say where it leads.
        expect(at({ name: '주문 조회' })).toBe('isolation-required');
    });
    it('changes nothing about a service without that permission', () => {
        const usual = { isolated: false, environment: 'production' } as const;
        const names = ['상담 신청', '저장', '구매하기', '좋아요'];
        expect(names.map((name) => decide({ name }, { scope: usual }))).toEqual([
            'isolation-required',
            'isolation-required',
            'external-or-sensitive',
            'isolation-required',
        ]);
    });
});
