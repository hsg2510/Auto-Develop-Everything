import type {
    ActionSpec,
    Evidence,
    FeatureRecord,
    Picture,
    ReportView,
    Transition,
    UIState,
} from '@ade/contracts';
import { sampleView } from './sample.js';

const origin = 'https://shop.example.invalid';
const { serviceId, runId } = sampleView;

function control(id: string, name: string, extra: Partial<ActionSpec> = {}): ActionSpec {
    const flags = { disabled: false, ambiguous: false, sensitive: false };
    return { id, kind: 'click', name, role: 'button', context: '', ...flags, ...extra };
}
const link = (id: string, name: string, path: string) =>
    control(id, name, { role: 'link', href: path.startsWith('/') ? origin + path : path });
const menu = [
    link('go-goods', '상품', '/goods'),
    link('go-help', '도움말', '/help'),
    link('go-about', '회사 소개', '/about'),
];
const blog = link('blog', '블로그', 'https://blog.example.com/shop');

/** Controls one below the other, so that the picture has a place for each of them. */
function pictureOf(id: string, actions: readonly ActionSpec[]): Picture {
    const spots = actions.map((action, index) => ({
        actionId: action.id,
        x: 40,
        y: 60 + index * 120,
        width: 160,
        height: 40,
    }));
    const size = { width: 800, height: 1600, view: { top: 0, height: 450 } };
    return { evidenceId: 'shot-' + id, ...size, whole: true, spots };
}
interface Page {
    readonly id: string;
    readonly path: string;
    readonly title: string;
    readonly actions: readonly ActionSpec[];
    readonly dialog?: string;
    readonly by?: readonly string[];
}
const list = [
    link('go-one', '파란 컵 보기', '/goods/1'),
    link('go-two', '빨간 컵 보기', '/goods/2'),
];
const order = control('order', '주문 방법 +', { role: 'disclosure' });
const pages: readonly Page[] = [
    {
        id: 'start',
        path: '/',
        title: '컵 가게 | 컵 상점',
        actions: [...menu, blog, link('banner', '지금 상품 보기', '/goods')],
    },
    {
        id: 'goods',
        path: '/goods',
        title: '모든 상품 — 컵과 접시 | 컵 상점',
        actions: [...menu, ...list, control('sort', '정렬', { kind: 'select', option: '이름순' })],
        by: ['go-goods'],
    },
    {
        id: 'one',
        path: '/goods/1',
        title: '파란 컵 | 컵 상점',
        actions: [...menu, control('buy', '구매'), control('ask', '문의')],
        by: ['go-goods', 'go-one'],
    },
    {
        id: 'asking',
        path: '/goods/1',
        title: '파란 컵 | 컵 상점',
        actions: [control('close', '닫기')],
        dialog: '문의하기',
        by: ['go-goods', 'go-one', 'ask'],
    },
    {
        id: 'help',
        path: '/help',
        title: '도움말 | 컵 상점',
        actions: [...menu, order],
        by: ['go-help'],
    },
    {
        id: 'help-open',
        path: '/help',
        title: '도움말 | 컵 상점',
        actions: [...menu, control('order-less', '주문 방법 −', { role: 'disclosure' })],
        by: ['go-help', 'order'],
    },
    { id: 'about', path: '/about', title: '회사 소개 | 컵 상점', actions: menu, by: ['go-about'] },
];
const template = (path: string) => path.replace(/\/\d+$/u, '/:id');
const states = pages.map(
    ({ id, path, title, actions, dialog, by = [] }): UIState => ({
        id,
        template: template(path),
        instances: [origin + path],
        observation: {
            url: origin + path,
            title,
            revision: 'r-' + id,
            actions,
            dialogs: dialog === undefined ? [] : [dialog],
            headings: [title.split(' | ')[0] ?? ''],
            summary: '',
            stable: true,
            network: [],
        },
        evidenceIds: ['shot-' + id],
        path: by,
        picture: pictureOf(id, actions),
    })
);
const steps = [
    ['start', 'go-goods', 'goods'],
    ['start', 'go-help', 'help'],
    ['start', 'banner', 'goods'],
    ['start', 'go-about', 'about'],
    ['goods', 'go-one', 'one'],
    ['one', 'ask', 'asking'],
    ['asking', 'close', 'one'],
    ['help', 'order', 'help-open', '+ 주문 방법 − · + link · + 배송 안내 · − 주문 방법 +'],
    ['help-open', 'order-less', 'help'],
    ['about', 'go-about', 'about'],
] as const;
const transitions = steps.map(
    ([from, actionId, to, effect = ''], index): Transition => ({
        id: 't-' + String(index),
        from,
        to,
        attemptId: 'try-' + String(index),
        actionId,
        effect,
        evidenceIds: ['shot-' + to],
    })
);
function feature(action: ActionSpec): FeatureRecord {
    const holders = states.filter(({ observation }) =>
        observation.actions.some(({ id }) => id === action.id)
    );
    const lists = {
        aliases: [],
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
    return {
        id: 'f-' + action.id,
        name: action.name,
        description: action.name,
        category: '탐색',
        context: '',
        actionIds: [action.id],
        stateIds: holders.map(({ id }) => id),
        levels: ['Discovered'],
        confidence: 0.6,
        verdict: 'UNCHECKED',
        ...lists,
    };
}
const known = new Map(pages.flatMap(({ actions }) => actions.map((action) => [action.id, action])));
function shot(id: string, index: number): Evidence {
    const sha256 = String(index + 1).repeat(64);
    return {
        id: 'shot-' + id,
        serviceId,
        runId,
        kind: 'screenshot',
        path: `evidence/${sha256}.webp`,
        sha256,
        bytes: 100,
        capturedAt: sampleView.run.startedAt,
        collector: 'playwright',
        masked: true,
        expiresAt: null,
    };
}

const { insight, autonomy, ...common } = sampleView;
if (!insight || !autonomy) throw new Error('Incomplete sample');
const { lifecycle: _lifecycle, ...counters } = sampleView.run;
/** A small shop: a menu on every page, products of one kind, a dialog and a text that unfolds. */
export const shopView: ReportView = {
    ...common,
    schemaVersion: 1,
    url: origin + '/',
    scope: { ...sampleView.scope, origin, policyVersion: 1 },
    run: { ...counters, stopReason: 'Exhausted' },
    features: Array.from(known.values(), (action) => feature(action)),
    relations: [],
    states,
    transitions,
    attempts: [],
    evidence: pages.map(({ id }, index) => shot(id, index)),
    scenarios: [],
    pending: [{ stateId: 'one', actionId: 'buy', reason: 'external-or-sensitive' }],
};
/** The shop after as many cups were opened. The first one is `one`. */
export function moreCups(count: number): ReportView {
    const goods = states.find(({ id }) => id === 'goods');
    const one = states.find(({ id }) => id === 'one');
    const step = transitions.find(({ to }) => to === 'one');
    if (!goods || !one || !step) throw new Error('Incomplete shop');
    const cups = Array.from({ length: count - 1 }, (_, index) => {
        const id = 'cup-' + String(index + 2);
        const path = '/goods/' + String(index + 2);
        const name = String(index + 2) + '번 컵';
        const observation = {
            ...one.observation,
            url: origin + path,
            title: name + ' | 컵 상점',
            headings: [name],
        };
        const action = link('go-' + id, name + ' 보기', path);
        const state: UIState = { ...one, id, instances: [origin + path], observation };
        return { action, state, step: { ...step, id: 't-' + id, to: id, actionId: action.id } };
    });
    const actions = [...goods.observation.actions, ...cups.map(({ action }) => action)];
    const shelf = { ...goods, observation: { ...goods.observation, actions } };
    return {
        ...shopView,
        states: [
            ...states.map((state) => (state === goods ? shelf : state)),
            ...cups.map(({ state }) => state),
        ],
        transitions: [...transitions, ...cups.map((cup) => cup.step)],
    };
}
