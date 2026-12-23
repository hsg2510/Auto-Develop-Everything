import { expect, it } from 'vitest';
import type { ReportView } from '@ade/contracts';
import { projectFlow, type FlowScreen } from './flow.js';
import { ReportBundleRenderer } from './index.js';
import { sampleView } from './testing/sample.js';
import { shopView } from './testing/shop.js';

const screens = projectFlow(shopView);
function screen(id: string, from: readonly FlowScreen[] = screens): FlowScreen {
    const found = from.find((item) => item.id === id);
    if (!found) throw new Error('No screen ' + id);
    return found;
}
function item(screenId: string, actionId: string) {
    const found = screen(screenId).items.find((entry) => entry.actionId === actionId);
    if (!found) throw new Error('No control ' + actionId);
    return found;
}

it('lists every screen once, below the one that leads to it, with a name of its own', () => {
    expect(screens.map(({ id, depth, parent, name }) => [id, depth, parent, name])).toEqual([
        ['start', 0, null, '컵 가게'],
        ['goods', 1, 'start', '모든 상품'],
        ['one', 2, 'goods', '파란 컵'],
        ['asking', 3, 'one', '문의하기'],
        ['help', 1, 'start', '도움말'],
        ['about', 1, 'start', '회사 소개'],
    ]);
    expect(screen('goods').detail).toBe('컵과 접시');
    expect(screen('help').stateIds).toEqual(['help', 'help-open']);
    expect(screen('asking').dialog).toBe(true);
});
it('joins several ways from one screen to the same place', () => {
    const [goods, help, about] = screen('start').moves;
    expect(goods).toMatchObject({ to: 'goods', first: true });
    expect(goods?.causes.map(({ actionId }) => actionId)).toEqual(['go-goods', 'banner']);
    expect([help?.to, about?.to]).toEqual(['help', 'about']);
    // The way back to a known screen is a way, but not the one that found it.
    expect(screen('asking').moves).toMatchObject([{ to: 'one', first: false }]);
});
it('tells what a control did, where it leads and why it was not used', () => {
    expect(item('start', 'banner')).toMatchObject({ outcome: 'move', tried: true, to: 'goods' });
    expect(item('help', 'order')).toMatchObject({ outcome: 'change', result: 'help-open' });
    expect(item('help', 'order-less')).toMatchObject({ later: true, result: 'help' });
    expect(item('about', 'go-about')).toMatchObject({ outcome: 'same', tried: true });
    expect(item('start', 'blog')).toMatchObject({ outcome: 'out', note: 'blog.example.com' });
    expect(item('one', 'buy')).toMatchObject({ outcome: 'held', note: 'external-or-sensitive' });
    expect(item('goods', 'sort')).toMatchObject({ outcome: 'idle', note: null });
    // The page of the second cup was never opened, so nothing is claimed about it.
    expect(item('goods', 'go-two')).toMatchObject({ outcome: 'idle', to: null });
});
it('says when the result of a control is known from another screen only', () => {
    expect(item('help', 'go-goods')).toMatchObject({ outcome: 'move', tried: false, to: 'goods' });
    expect(item('help', 'go-goods').common).toBe(true);
    expect(item('help', 'order').common).toBe(false);
    expect(item('start', 'banner').common).toBe(false);
});
it('keeps all controls of a feature that consists of several', () => {
    const form = screen('form', projectFlow(sampleView));
    expect(form.items.map(({ actionId }) => actionId)).toEqual([
        'fill-title',
        'fill-hours',
        'save',
    ]);
    expect(new Set(form.items.map(({ featureId }) => featureId))).toEqual(new Set(['create-task']));
});
it('orders the controls as they stand on the screen', () => {
    const [first, ...others] = shopView.states;
    if (!first?.picture) throw new Error('No picture');
    const spots = first.picture.spots.map((spot) => ({ ...spot, y: 1500 - spot.y }));
    const turned = { ...first, picture: { ...first.picture, spots } };
    const [start] = projectFlow({ ...shopView, states: [turned, ...others] });
    const ids = start?.items.map(({ actionId }) => actionId);
    expect(ids).toEqual(['banner', 'blog', 'go-about', 'go-help', 'go-goods']);
});
it('takes a page with two addresses as one screen', () => {
    const [first, ...others] = shopView.states;
    if (!first) throw new Error('No page');
    const { picture, observation, ...rest } = first;
    expect(picture).toBeDefined();
    const url = shopView.scope.origin + '/index';
    const again = {
        ...rest,
        id: 'again',
        template: '/index',
        instances: [url],
        observation: { ...observation, url },
        path: ['go-help', 'go-home'],
    };
    const joined = projectFlow({ ...shopView, states: [first, ...others, again] });
    expect(joined.map(({ id }) => id)).toEqual(screens.map(({ id }) => id));
    expect(screen('start', joined).stateIds).toEqual(['start', 'again']);
});
it('does not guess which page opens when several share an address', () => {
    // A shop may tell its products apart by something that a report leaves out.
    const states = shopView.states.map((state) => {
        const actions = state.observation.actions.map((action) =>
            action.id === 'go-one' || action.id === 'go-two'
                ? { ...action, href: shopView.scope.origin + '/item' }
                : action
        );
        const url = state.id === 'one' ? shopView.scope.origin + '/item' : state.observation.url;
        return { ...state, observation: { ...state.observation, actions, url } };
    });
    const one = states.find(({ id }) => id === 'one');
    if (!one) throw new Error('No page');
    const title = '빨간 컵 | 컵 상점';
    const two = {
        ...one,
        id: 'two',
        observation: { ...one.observation, title, headings: ['빨간 컵'] },
    };
    const both = projectFlow({ ...shopView, states: [...states, two] });
    const item = screen('goods', both).items.find(({ actionId }) => actionId === 'go-two');
    expect(item).toMatchObject({ outcome: 'idle', to: null });
});
it('works for a run without a single screen', () => {
    const empty: ReportView = {
        ...shopView,
        states: [],
        transitions: [],
        features: [],
        pending: [],
    };
    expect(projectFlow(empty)).toEqual([]);
});

const page = (view: ReportView, captures?: ReadonlyMap<string, Uint8Array>) => {
    const [file] = new ReportBundleRenderer().render(view, ['html'], captures);
    if (!file) throw new Error('No page');
    const data = /id="capture-data">(.*?)<\/script>/su.exec(file.content)?.[1] ?? '';
    return JSON.parse(data) as Record<string, string>;
};
it('puts captures into the page until it would become too large', () => {
    const small = new Uint8Array(1000);
    const large = new Uint8Array(15_999_500);
    expect(page(shopView)).toEqual({});
    const captures = new Map([
        ['shot-start', small],
        ['shot-goods', large],
        ['shot-one', small],
    ]);
    expect(Object.keys(page(shopView, captures))).toEqual(['shot-start', 'shot-one']);
});
it('rejects a picture whose file or controls are not part of the run', () => {
    const [first, ...others] = shopView.states;
    if (!first?.picture) throw new Error('No picture');
    const { picture } = first;
    const [spot] = picture.spots;
    if (!spot) throw new Error('No spot');
    const render = (changed: Partial<typeof picture>) => () =>
        page({
            ...shopView,
            states: [{ ...first, picture: { ...picture, ...changed } }, ...others],
        });
    expect(render({})).not.toThrow();
    expect(render({ evidenceId: 'elsewhere' })).toThrow('Missing evidence reference');
    expect(render({ spots: [{ ...spot, actionId: 'other' }] })).toThrow(
        'Missing control reference'
    );
});
