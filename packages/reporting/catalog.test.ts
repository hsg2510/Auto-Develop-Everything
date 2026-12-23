import { expect, it } from 'vitest';
import type { ActionSpec, ReportView, UIState } from '@ade/contracts';
import { projectCatalog, type Catalog, type Job } from './catalog.js';
import { projectFlow } from './flow.js';
import { sampleView } from './testing/sample.js';
import { shopView } from './testing/shop.js';
import { cleanName, isDeed, isPayment, together, withObject } from './wording.js';

const catalogOf = (view: ReportView) => projectCatalog(view, projectFlow(view));
const jobsOf = ({ areas }: Catalog) => areas.flatMap(({ jobs }) => jobs);
function job(name: string, view: ReportView = shopView): Job {
    const found = jobsOf(catalogOf(view)).find((item) => item.name === name);
    if (!found) throw new Error('No function ' + name);
    return found;
}
function state(id: string): UIState {
    const found = shopView.states.find((item) => item.id === id);
    if (!found) throw new Error('No state ' + id);
    return found;
}
/** The shop with other controls on one of its pages. */
function changed(id: string, change: (actions: readonly ActionSpec[]) => readonly ActionSpec[]) {
    const { observation, ...rest } = state(id);
    const actions = [...change(observation.actions)];
    const page = { ...rest, observation: { ...observation, actions } };
    return { ...shopView, states: shopView.states.map((item) => (item.id === id ? page : item)) };
}
const origin = shopView.scope.origin;
/** The shop after the second cup was opened as well. */
function twoCups(): ReportView {
    const { picture, observation, ...one } = state('one');
    expect(picture).toBeDefined();
    const url = origin + '/goods/2';
    const title = '빨간 컵 | 컵 상점';
    const page = { ...observation, url, title, headings: ['빨간 컵'] };
    const two = { ...one, id: 'two', instances: [url], observation: page };
    const [step] = shopView.transitions;
    if (!step) throw new Error('No step');
    const opened = { ...step, id: 't-two', from: 'goods', to: 'two', actionId: 'go-two' };
    return {
        ...shopView,
        states: [...shopView.states, two],
        transitions: [...shopView.transitions, opened],
    };
}

it('tells what can be done instead of listing buttons', () => {
    const { service, areas } = catalogOf(shopView);
    expect(service).toBe('컵 상점');
    const told = areas.map(({ name, jobs }) => [
        name,
        jobs.map((item) => [item.name, item.where, item.status, item.note]),
    ]);
    expect(told).toEqual([
        [
            '모든 상품',
            [
                ['정렬 고르기', '모든 상품 화면', 'idle', null],
                ['상품 구매하기', '상품 화면', 'held', 'payment-confirmation'],
                ['상품 문의하기', '상품 화면', 'seen', null],
            ],
        ],
        ['도움말', [['주문 방법 펼쳐 보기', '도움말 화면', 'seen', null]]],
    ]);
});
it('lists pages to read, other services and pages that were not opened apart', () => {
    const { readings, links, unopened, ways } = catalogOf(shopView);
    expect(readings).toEqual(['about']);
    expect(links).toMatchObject([{ name: '블로그', host: 'blog.example.com' }]);
    expect(unopened.map(({ name }) => name)).toEqual(['빨간 컵 보기']);
    expect(ways['/goods']?.map(({ name }) => name)).toEqual(['상품', '지금 상품 보기']);
    // Closing a dialog shows the page below it again. Nobody gets there that way.
    expect(ways['/goods/:id']?.map(({ name }) => name)).toEqual(['파란 컵 보기']);
});
it('puts every control into exactly one place', () => {
    for (const view of [shopView, sampleView, twoCups()]) {
        const catalog = catalogOf(view);
        const { ways, rest, links, unopened } = catalog;
        const places = [
            ...jobsOf(catalog).flatMap(({ controls }) => controls),
            ...Object.values(ways).flat(),
            ...Object.values(rest).flat(),
            ...links.flatMap(({ controls }) => controls),
            ...unopened,
        ].map(({ item }) => item.actionId);
        const known = view.states.flatMap(({ observation }) => observation.actions);
        expect(places.toSorted()).toEqual([...new Set(known.map(({ id }) => id))].toSorted());
    }
});
it('counts products as one function, and their buttons once', () => {
    const view = twoCups();
    const list = job('상품 2개 골라 보기', view);
    expect(list).toMatchObject({ kind: 'list', status: 'seen', choices: ['one', 'two'] });
    expect(job('상품 구매하기', view).controls).toHaveLength(1);
    expect(catalogOf(view).unopened).toEqual([]);
});
it('takes a dialog and its fields as part of what opens it', () => {
    const form = job('새 작업 만들기', sampleView);
    expect(form).toMatchObject({ kind: 'form', status: 'seen' });
    expect(form.controls.map(({ name, part }) => [name, part])).toEqual([
        ['새 작업', null],
        ['제목', 'field'],
        ['예상 시간', 'field'],
        ['저장', 'press'],
    ]);
});
it('does not claim more about a login than that it was asked for', () => {
    const view = changed('about', ([first, ...others]) => {
        if (!first) throw new Error('No control');
        const sign = { ...first, id: 'sign-in', name: '로그인', href: origin + '/login' };
        return [first, ...others, sign];
    });
    const { areas } = catalogOf(view);
    expect(areas.at(-1)).toMatchObject({
        name: '계정',
        jobs: [{ name: '로그인하기', status: 'held', note: 'login-required' }],
    });
});
/** The shop with pages for members that all have the title of the start page. */
function withMembers(): ReportView {
    const start = state('start');
    const { picture, ...help } = state('help');
    expect(picture).toBeDefined();
    const [menu] = start.observation.actions;
    if (!menu) throw new Error('No link');
    const link = (id: string, name: string, path: string) => ({
        ...menu,
        id,
        name,
        href: origin + path,
    });
    const { href, ...button } = link('leave', '알림 끄기', '/my/');
    expect(href).toBeDefined();
    const own = [link('go-orders', '주문 조회', '/my/'), link('go-points', '적립금 (3)', '/my/')];
    const actions = [...start.observation.actions, link('go-my', '내 정보', '/my')];
    const page = (
        id: string,
        path: string,
        way: readonly string[],
        more: readonly ActionSpec[]
    ) => {
        const url = origin + path;
        const { title } = start.observation;
        const content = { url, title, headings: [], actions: [...actions, ...more] };
        const observation = { ...help.observation, ...content };
        return { ...help, id, template: path, instances: [url], path: [...way], observation };
    };
    const [, ...others] = shopView.states;
    const states = [
        page('start', '/', [], []),
        ...others,
        page('my', '/my', ['go-my'], own),
        page('orders', '/my/', ['go-my', 'go-orders'], own),
        page('points', '/my/', ['go-my', 'go-points'], [...own, { ...button, role: 'button' }]),
    ];
    const [step] = shopView.transitions;
    if (!step) throw new Error('No step');
    const opened = [
        { ...step, id: 't-my', from: 'start', to: 'my', actionId: 'go-my' },
        { ...step, id: 't-orders', from: 'my', to: 'orders', actionId: 'go-orders' },
        { ...step, id: 't-points', from: 'my', to: 'points', actionId: 'go-points' },
    ];
    return { ...shopView, states, transitions: [...shopView.transitions, ...opened] };
}
it('names pages with the title of the start page after the links that open them', () => {
    const view = withMembers();
    const names = new Map(projectFlow(view).map(({ id, name }) => [id, name]));
    expect(['my', 'orders', 'points'].map((id) => names.get(id))).toEqual([
        '내 정보',
        '주문 조회',
        '적립금',
    ]);
    const area = catalogOf(view).areas.find(({ name }) => name === '내 정보');
    expect(area?.jobs.map(({ name, where }) => [name, where])).toEqual([
        ['알림 끄기', '적립금 화면'],
    ]);
    expect(area?.pages).toEqual(['my', 'orders', 'points']);
});
it('keeps controls without a name apart and does not invent one', () => {
    const view = changed('about', ([first, ...others]) => {
        if (!first) throw new Error('No control');
        const { href, ...plain } = first;
        expect(href).toBeDefined();
        return [first, ...others, { ...plain, id: 'icon', name: 'generic', role: 'generic' }];
    });
    const { rest } = catalogOf(view);
    expect(rest['nameless']?.map(({ item }) => item.actionId)).toEqual(['icon']);
    expect(jobsOf(catalogOf(view)).map(({ name }) => name)).toEqual(
        jobsOf(catalogOf(shopView)).map(({ name }) => name)
    );
});
it('tells what was refused from what was not reached yet', () => {
    const name = '재고 알림 신청';
    const view = changed('one', (actions) =>
        actions.map((action) => (action.id === 'buy' ? { ...action, name } : action))
    );
    const status = ['permission-create', 'queued'].map((reason) => {
        const pending = [{ stateId: 'one', actionId: 'buy', reason }];
        return job('재고 알림 신청하기', { ...view, pending }).status;
    });
    expect(status).toEqual(['held', 'idle']);
});
it('works for a run without a single screen', () => {
    const empty = { ...shopView, states: [], transitions: [], features: [], pending: [] };
    expect(catalogOf(empty)).toMatchObject({ areas: [], readings: [], links: [], unopened: [] });
});

it('reads names as they are meant', () => {
    expect(cleanName('자세히 보기 →')).toBe('자세히 보기');
    expect(cleanName('컵 가게 컵 가게')).toBe('컵 가게');
    expect(cleanName('generic')).toBe('');
    expect(isDeed('무료 진단 신청')).toBe(true);
    expect(isDeed('구매평 보기')).toBe(false);
    expect(isPayment('결제하기')).toBe(true);
    expect(isPayment('구매평')).toBe(false);
});
it('puts words together so that they can be read at a glance', () => {
    expect(withObject('삭제', '작업 목록')).toBe('작업 삭제하기');
    expect(withObject('삭제', '')).toBe('삭제하기');
    expect(withObject('프로젝트 만들기', '작업')).toBe('프로젝트 만들기');
    expect(together(['이용 규칙', '장비 목록 보기'], '보기')).toBe('이용 규칙·장비 목록 보기');
    expect(together(['가', '나', '다', '라', '마'], '보기')).toBe('가 등 5가지 보기');
    expect(together(['되나요?', '얼마인가요?'], '펼쳐 보기')).toBe('질문 2개 펼쳐 보기');
    expect(together(['주차별 커리큘럼 펼치기'], '펼쳐 보기')).toBe('주차별 커리큘럼 펼쳐 보기');
});
