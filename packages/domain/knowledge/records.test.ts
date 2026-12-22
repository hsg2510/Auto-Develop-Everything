import { describe, expect, it } from 'vitest';
import type { ActionSpec, Evidence, Scope, UIState } from '@ade/contracts';
import { FeatureMap } from './index.js';
import { recordPlace } from './records.js';

const scope: Scope = {
    serviceId: 'svc',
    origin: 'https://app.test',
    environment: 'sandbox',
    role: 'guest',
    isolated: true,
    allow: ['read', 'ui'],
    ai: false,
    screenshots: false,
    policyVersion: 2,
};
const proof: Evidence = {
    id: 'e',
    serviceId: 'svc',
    runId: 'r',
    kind: 'snapshot',
    path: 'e.json',
    sha256: 'a'.repeat(64),
    bytes: 1,
    capturedAt: 0,
    collector: 'v1',
    masked: true,
    expiresAt: null,
};
function action(id: string, context: string, patch: Partial<ActionSpec> = {}): ActionSpec {
    return {
        id,
        kind: 'click',
        name: '삭제',
        role: 'button',
        context,
        disabled: false,
        ambiguous: false,
        sensitive: false,
        ...patch,
    };
}
function state(id: string, actions: readonly ActionSpec[], patch: Partial<UIState> = {}): UIState {
    return {
        id,
        template: '/projects',
        instances: [],
        evidenceIds: ['e'],
        path: [],
        observation: {
            url: scope.origin + '/projects',
            title: '',
            revision: id,
            actions,
            dialogs: [],
            headings: [],
            summary: '',
            stable: true,
            network: [],
        },
        ...patch,
    };
}
function mapOf(...states: readonly UIState[]): FeatureMap {
    const map = new FeatureMap(scope);
    for (const item of states) map.discover(item, [proof], []);
    return map;
}
function form(id: string, label: string): ActionSpec[] {
    const context = `row ${label} / form 편집`;
    return [
        action('f' + id, context, { name: '제목', role: 'textbox', kind: 'fill' }),
        action('s' + id, context, { name: '저장', submit: true }),
    ];
}
function link(id: string, context: string, name: string, href: string): ActionSpec {
    return action(id, context, { role: 'link', name, href: scope.origin + href });
}
const list = 'section 내 프로젝트 / ';

describe('record instances', () => {
    it.each(['row', 'tr', 'li', 'listitem', 'article'])(
        'counts one feature per %s list',
        (role) => {
            const map = mapOf(
                state('s1', [
                    action('a1', list + role + ' 여름'),
                    action('a2', list + role + ' 겨울'),
                ])
            );
            const { features, discoveries } = map.snapshot();
            expect(features).toHaveLength(1);
            expect(features[0]).toMatchObject({
                name: '삭제',
                context: list + role,
                actionIds: ['a1', 'a2'],
            });
            expect(features[0]?.claims).toHaveLength(1);
            expect(discoveries).toHaveLength(1);
            expect(map.featureId('s1', 'a1')).toBe(features[0]?.id);
            expect(map.featureId('s1', 'a2')).toBe(features[0]?.id);
        }
    );
    it('recognizes a record that appears later and one from another run', () => {
        const map = mapOf(
            state('s1', [action('a1', list + 'row 여름')]),
            state('s2', [action('a1', list + 'row 여름'), action('a9', list + 'row 새 기록')])
        );
        expect(map.snapshot().features).toHaveLength(1);
        const other = mapOf(state('s1', [action('b', list + 'row 가을')]));
        expect(other.snapshot().features[0]?.id).toBe(map.snapshot().features[0]?.id);
    });
    it('separates different controls, lists and nested regions', () => {
        const map = mapOf(
            state('s1', [
                action('a1', list + 'row 여름'),
                action('a2', list + 'row 여름', { name: '수정' }),
                action('a3', 'section 보관함 / row 여름'),
                action('a4', list + 'row 여름 / form 이름 변경'),
                action('a5', list + 'row 겨울 / form 이름 변경'),
                action('a6', list.replace(' / ', '')),
            ])
        );
        expect(
            map
                .snapshot()
                .features.map((f) => f.context)
                .toSorted()
        ).toEqual(
            [
                list + 'row',
                list + 'row',
                'section 보관함 / row',
                list + 'row / form 이름 변경',
                'section 내 프로젝트',
            ].toSorted()
        );
    });
    it('keeps equal names in one row apart and pairs them across rows', () => {
        const map = mapOf(
            state('s1', [
                action('a1', 'row 여름', { name: '수정' }),
                action('a2', 'row 여름', { name: '수정' }),
                action('b1', 'row 겨울', { name: '수정' }),
                action('b2', 'row 겨울', { name: '수정' }),
            ])
        );
        const [a1, a2, b1, b2] = ['a1', 'a2', 'b1', 'b2'].map((id) => map.featureId('s1', id));
        expect(map.snapshot().features).toHaveLength(2);
        expect(a1).not.toBe(a2);
        expect([b1, b2]).toEqual([a1, a2]);
    });
    it.each(['li', 'row [private]'])(
        'treats equal controls in unnamed "%s" as records',
        (context) => {
            const field = { name: '수량', role: 'textbox' };
            const map = mapOf(
                state('s1', [
                    action('a1', context),
                    action('a2', context),
                    action('f1', context, { ...field, kind: 'fill' }),
                    action('p1', context, { ...field, kind: 'press', key: 'Enter' }),
                    action('f2', context, { ...field, kind: 'fill' }),
                    action('p2', context, { ...field, kind: 'press', key: 'Enter' }),
                ])
            );
            expect(map.snapshot().features.map((f) => f.actionIds)).toEqual([
                ['a1', 'a2'],
                ['f1', 'p1', 'f2', 'p2'],
            ]);
        }
    );
    it('joins the form of every row into one workflow', () => {
        const map = mapOf(state('s1', [...form('1', '여름'), ...form('2', '겨울')]));
        expect(map.snapshot().features).toHaveLength(1);
        expect(map.snapshot().features[0]).toMatchObject({
            name: '저장',
            context: 'row / form 편집',
            actionIds: ['f1', 's1', 'f2', 's2'],
            inputs: ['제목'],
        });
    });
    it('ignores record addresses but not the destinations of a menu', () => {
        const rows = [
            link('a1', 'row 여름', '열기', '/p/summer'),
            link('a2', 'row 겨울', '열기', '/p/winter'),
        ];
        const menu = [
            link('m1', 'nav / li 설정', '설정', '/settings'),
            link('m2', 'nav / li', '도움말', '/help'),
        ];
        const map = mapOf(
            state('s1', [...rows, ...menu]),
            state('s2', menu, { template: '/settings' })
        );
        const { features, discoveries } = map.snapshot();
        expect(features.map((f) => f.name)).toEqual(['열기', '설정', '도움말']);
        expect(features[0]?.actionIds).toEqual(['a1', 'a2']);
        expect(discoveries).toHaveLength(3);
        expect(features[1]?.stateIds).toEqual(['s1', 's2']);
    });
    it('leaves labels, order and separators out of the identity', () => {
        const rows = [action('a1', list + 'row A / B'), action('a2', list + 'row C')];
        const map = mapOf(state('s1', rows));
        const reversed = mapOf(state('s1', rows.toReversed()));
        expect(map.snapshot().features).toHaveLength(1);
        expect(reversed.featureId('s1', 'a1')).toBe(map.featureId('s1', 'a1'));
    });
});

describe('recordPlace', () => {
    it.each([
        ['section 내 프로젝트 / row 여름', 'section 내 프로젝트 / row', '여름'],
        ['article 글 / section 댓글 / li 김', 'article / section 댓글 / li', '김'],
        ['article 글 / li', 'article / li', ''],
        ['tr A / B / form 편집 / 추가', 'tr / form 편집 / 추가', 'A / B'],
        ['ROW x', 'ROW', 'x'],
    ])('%s', (context, shared, label) => {
        expect(recordPlace(context)).toEqual({ context: shared, label });
    });
    it('finds no record in ordinary regions', () => {
        for (const context of ['', 'header', 'section rows / form', 'nav list', 'articles 여름'])
            expect(recordPlace(context)).toBeUndefined();
    });
});

it('keeps feature IDs of contexts without records from earlier versions', () => {
    // Computed with the Phase 2 implementation. Stored reports refer to such IDs.
    const context = 'section Account / form Update';
    const map = mapOf(
        state('s1', [
            action('open', 'header', { name: 'Open' }),
            action('docs', 'footer', {
                name: 'Docs',
                role: 'link',
                href: scope.origin + '/docs',
            }),
            action('fill', context, { name: 'Label', role: 'textbox', kind: 'fill' }),
            action('save', context, { name: 'Save', submit: true }),
            action('hover', 'toolbar', { name: 'More', kind: 'hover' }),
            action('x1', 'section A / B', { name: 'Twice' }),
            action('x2', 'section A / B', { name: 'Twice' }),
        ])
    );
    expect(map.snapshot().features.map((f) => f.id)).toEqual([
        'f_ff94848bf52668daeab52050',
        'f_03468785d7e026eba056dc92',
        'f_f4deb3d180d90557226a2bbc',
        'f_1150ec4e9b3f92c0eed9f578',
        'f_7b6a8a9da26178be105cbeeb',
        'f_116e9bb29fdded882483dd69',
    ]);
});

it('counts a button in the page frame once, however many pages repeat it', () => {
    const logout = action('out', 'header', { name: 'Sign out' });
    const local = action('info', 'section Notes', { name: 'Details' });
    const map = mapOf(
        state('s1', [logout, local]),
        state('s2', [logout, local], { template: '/tasks' })
    );
    const pages = map.snapshot().features.map(({ name, stateIds }) => [name, stateIds]);
    expect(pages).toEqual([
        ['Sign out', ['s1', 's2']],
        ['Details', ['s1']],
        ['Details', ['s2']],
    ]);
    const { discoveries } = map.snapshot();
    expect(discoveries.map((d) => d.name)).toEqual(['Sign out', 'Details', 'Details']);
    expect(FeatureMap.restore(scope, map.memento()).snapshot()).toEqual(map.snapshot());
});

it('keeps equal buttons side by side in the page frame apart', () => {
    const icons = [action('i1', 'header', { name: '' }), action('i2', 'header', { name: '' })];
    const map = mapOf(state('s1', icons));
    expect(map.snapshot().features).toHaveLength(2);
    expect(FeatureMap.restore(scope, map.memento()).snapshot()).toEqual(map.snapshot());
});

describe('roles', () => {
    const shared = action('a1', 'header', { name: '검색' });
    const member = state('s2', [shared, action('a2', 'header')], { role: 'member' });
    it('says nothing about roles while a run uses a single one', () => {
        const map = mapOf(state('s1', [shared]));
        expect(map.snapshot().features.every((f) => !('roles' in f))).toBe(true);
    });
    it('lists every role that saw a feature once a second one exists', () => {
        const map = mapOf(state('s1', [shared, action('a3', 'footer')]), member, member);
        const roles = map.snapshot().features.map((f) => [f.actionIds[0], f.roles]);
        expect(roles).toEqual([
            ['a1', ['guest', 'member']],
            ['a3', ['guest']],
            ['a2', ['member']],
        ]);
    });
});
