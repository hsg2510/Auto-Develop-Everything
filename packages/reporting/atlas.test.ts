import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type Locator, type Page } from '@playwright/test';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ReportView } from '@ade/contracts';
import { ReportBundleRenderer } from './index.js';
import { moreCups, shopView } from './testing/shop.js';

let browser: Browser;
let root = '';
beforeAll(async () => {
    browser = await chromium.launch();
    root = await mkdtemp(path.join(tmpdir(), 'ade-atlas-'));
});
afterAll(async () => {
    await browser.close();
    await rm(root, { recursive: true, force: true });
});
/** One capture for each state. The amount of red tells them apart. */
async function paint(view: ReportView): Promise<ReadonlyMap<string, Uint8Array>> {
    const page = await browser.newPage({ viewport: { width: 800, height: 1600 } });
    const captures = new Map<string, Uint8Array>();
    for (const [index, { id }] of view.evidence.entries()) {
        const color = `rgb(${String(index * 30)},0,0)`;
        await page.setContent(`<body style="margin:0;background:${color}">`);
        captures.set(id, await page.screenshot());
    }
    await page.close();
    return captures;
}
/** The evidence whose capture an image shows. */
async function shown(image: Locator, view = shopView): Promise<string | undefined> {
    await image.scrollIntoViewIfNeeded();
    const red = await image.evaluate(async (element) => {
        if (!(element instanceof HTMLImageElement)) throw new Error('No image');
        await element.decode();
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        context?.drawImage(element, 0, 0, 1, 1);
        return context?.getImageData(0, 0, 1, 1).data[0] ?? 0;
    });
    return view.evidence[Math.round(red / 30)]?.id;
}
async function open(view: ReportView = shopView, width = 1280) {
    const [file] = new ReportBundleRenderer().render(view, ['html'], await paint(view));
    const dir = await mkdtemp(path.join(root, 'map-'));
    await writeFile(path.join(dir, 'report.html'), file?.content ?? '');
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text());
    });
    await page.goto(pathToFileURL(path.join(dir, 'report.html')).href);
    return { page, problems };
}
const menuAction = () => {
    const { href: _href, ...plain } = shopView.states[0]?.observation.actions[0] ?? fail();
    return plain;
};
function fail(): never {
    throw new Error('No control');
}
const node = (page: Page, id: string) => page.locator(`.node[data-id="${id}"]`);
const screens = async (page: Page) =>
    page.locator('.node').evaluateAll((all) => all.map((item) => item.dataset['id']));
const functions = async (page: Page) => page.locator('.node .job strong').allTextContents();
const tab = async (page: Page) =>
    page.evaluate(
        () => document.querySelector<HTMLElement>('#tabs [aria-pressed=true]')?.dataset['tab']
    );

it.each([1280, 390])('REPORT-MAP-01 opens a report with the map at %i px', async (width) => {
    const { page, problems } = await open(shopView, width);
    const tabs = await page.locator('#tabs button').allTextContents();
    expect(tabs).toEqual(['지도', '기능', '화면', '탐색 기록']);
    expect(await tab(page)).toBe('map');
    expect(await screens(page)).toEqual(['start', 'goods', 'one', 'asking', 'help', 'about']);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide).toBeLessThanOrEqual(width);
    const cut = await page.locator('.node, .node *').evaluateAll(
        (all) =>
            all.filter((item) => {
                const { right, width: size } = item.getBoundingClientRect();
                return item.closest('.shot') === null && size > 0 && right > innerWidth;
            }).length
    );
    expect(cut).toBe(0);
    expect(problems).toEqual([]);
    await page.close();
});

it('REPORT-MAP-04 shows what was pressed and what opened for every way', async () => {
    const { page } = await open();
    const pressed = node(page, 'help').locator('.pressed');
    expect(await pressed.locator('p').textContent()).toBe('클릭 도움말');
    expect(await node(page, 'help').locator('.screen strong').textContent()).toBe('5. 도움말');
    const ways = [
        ['goods', 'start'],
        ['one', 'goods'],
        ['asking', 'one'],
        ['help', 'start'],
        ['about', 'start'],
    ] as const;
    for (const [id, from] of ways) {
        expect(await node(page, id).locator('.pressed .shot .ring').count(), id).toBe(1);
        expect(await shown(node(page, id).locator('.pressed img'))).toBe('shot-' + from);
        expect(await shown(node(page, id).locator('.screen img'))).toBe('shot-' + id);
    }
    expect(await node(page, 'start').locator('.pressed').count()).toBe(0);
    await page.close();
});
it('REPORT-MAP-04 says when the place of the pressed control is not known', async () => {
    const states = shopView.states.map((state) => {
        const { picture } = state;
        if (state.id !== 'start' || !picture) return state;
        const spots = picture.spots.filter(({ actionId }) => actionId !== 'go-help');
        return { ...state, picture: { ...picture, spots } };
    });
    const { page } = await open({ ...shopView, states });
    const pressed = node(page, 'help').locator('.pressed');
    expect(await pressed.locator('.shot img').count()).toBe(1);
    expect(await pressed.locator('.ring').count()).toBe(0);
    expect(await pressed.textContent()).toContain('캡처에 누른 위치가 보이지 않음');
    expect(await node(page, 'about').textContent()).not.toContain('보이지 않음');
    await page.close();
});

it('REPORT-MAP-05 shows each function with its status and its place on the screen', async () => {
    const { page } = await open();
    const rows = node(page, 'one').locator('.job');
    const told = await rows.evaluateAll((all) =>
        all.map((row) => [
            row.querySelector('strong')?.textContent,
            row.querySelector('em')?.textContent,
            row.querySelectorAll('.shot .ring').length,
        ])
    );
    expect(told).toEqual([
        ['상품 구매하기', '누르지 않음', 1],
        ['상품 문의하기', '확인함', 1],
    ]);
    await page.close();
});
it('REPORT-MAP-05 shows the place on that screen, even if another one was used', async () => {
    // Only the second cup was asked about. The function still belongs to the first one.
    const transitions = moreCups(2).transitions.map((step) =>
        step.from === 'one' && step.to === 'asking' ? { ...step, from: 'cup-2' } : step
    );
    const [shot] = shopView.evidence;
    if (!shot) throw new Error('No capture');
    const extra = { ...shot, id: 'shot-cup-2', path: shot.path.replaceAll('1', 'e') };
    const states = moreCups(2).states.map((state) =>
        state.id === 'cup-2' && state.picture
            ? { ...state, picture: { ...state.picture, evidenceId: extra.id } }
            : state
    );
    const evidence = [...shopView.evidence, { ...extra, sha256: 'e'.repeat(64) }];
    const { page } = await open({ ...moreCups(2), states, transitions, evidence });
    const row = node(page, 'one').locator('.job', { hasText: '문의' });
    expect(await shown(row.locator('img'))).toBe('shot-one');
    await page.close();
});
it('REPORT-MAP-05 names the functions that are listed on another screen', async () => {
    const { page } = await open(moreCups(3));
    const cup = node(page, 'cup-2').locator('.leaves');
    expect(await cup.locator('h4').allTextContents()).toEqual(['다른 화면과 같은 기능']);
    expect(await cup.locator('.link').allTextContents()).toEqual([
        '상품 구매하기',
        '상품 문의하기',
    ]);
    const dialog = node(page, 'asking').locator('.leaves');
    expect(await dialog.locator('h4').allTextContents()).toEqual(['이 창을 여는 기능']);
    expect(await dialog.locator('.link').allTextContents()).toEqual(['상품 문의하기']);
    await page.close();
});
it('REPORT-MAP-05 does not repeat what almost every screen below the first one has', async () => {
    // As many pages without a way in have no sign-in, so that it is not the menu of all.
    const login = { ...menuAction(), id: 'login', name: '로그인', role: 'button' };
    const known = shopView.states.map((state) => {
        const actions = [login, ...state.observation.actions];
        return { ...state, observation: { ...state.observation, actions } };
    });
    const about = shopView.states.find(({ id }) => id === 'about');
    if (!about) throw new Error('No page');
    const apart = Array.from({ length: 6 }, (_, index) => {
        const name = 'apart-' + String(index);
        const url = about.observation.url.replace('about', name);
        const observation = { ...about.observation, url, title: name, headings: [name] };
        return { ...about, id: name, template: '/' + name, instances: [url], observation };
    });
    const { page } = await open({ ...shopView, states: [...known, ...apart] });
    expect(await node(page, 'start').locator('.job', { hasText: '로그인' }).count()).toBe(1);
    expect(await page.locator('.leaves .link', { hasText: '로그인' }).count()).toBe(0);
    expect(await node(page, 'about').locator('h4').textContent()).toBe('읽는 화면');
    expect(await node(page, 'start').locator('.screen').textContent()).toContain('시작 화면');
    expect(await node(page, 'apart-0').locator('.screen').textContent()).toContain(
        '들어온 길이 기록되지 않음'
    );
    await page.close();
});
it('REPORT-MAP-05 tells what a screen without functions is about', async () => {
    const headings = ['회사 소개', '컵 상점', '걸어온 길', '찾아오는 길', '채용', '연락처', '언론'];
    const states = shopView.states.map((state) =>
        state.id === 'about' ? { ...state, observation: { ...state.observation, headings } } : state
    );
    const { page } = await open({ ...shopView, states });
    const leaves = node(page, 'about').locator('.leaves');
    expect(await leaves.locator('h4').textContent()).toBe('읽는 화면');
    expect(await leaves.locator('p').allTextContents()).toEqual(headings.slice(2, 6));
    await page.close();
});

it('REPORT-MAP-06 keeps the tree and all names without captures', async () => {
    const states = shopView.states.map(({ picture, ...state }) => {
        expect(picture).toBeDefined();
        return { ...state, evidenceIds: [] };
    });
    const transitions = shopView.transitions.map((step) => ({ ...step, evidenceIds: [] }));
    const { page, problems } = await open({ ...shopView, states, transitions, evidence: [] });
    expect(await screens(page)).toHaveLength(6);
    const help = node(page, 'help');
    expect(await help.locator('.screen').textContent()).toContain('캡처 없음5. 도움말');
    expect(await help.locator('.pressed p').textContent()).toBe('클릭 도움말');
    expect(await help.textContent()).not.toContain('보이지 않음');
    expect(problems).toEqual([]);
    await page.close();
});

it.each([
    ['.screen', 'flow', '도움말'],
    ['.job', 'jobs', '주문 방법 펼쳐 보기확인함'],
])('REPORT-MAP-07 opens %s and comes back to the same place', async (target, name, title) => {
    const { page } = await open();
    await node(page, 'help').locator(target).scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    expect(before).toBeGreaterThan(200);
    await node(page, 'help').locator(target).click();
    expect(await tab(page)).toBe(name);
    expect(await page.locator('article h2').textContent()).toBe(title);
    await page.goBack();
    await expect.poll(() => tab(page)).toBe('map');
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(before);
    await page.close();
});

it('REPORT-MAP-07 comes back to the search and to what was unfolded', async () => {
    const { page } = await open(moreCups(6));
    await page.getByRole('searchbox').fill('컵');
    await page.locator('.more summary').click();
    const before = await screens(page);
    await node(page, 'cup-6').locator('.screen').click();
    await page.goBack();
    await expect.poll(() => tab(page)).toBe('map');
    expect(await page.getByRole('searchbox').inputValue()).toBe('컵');
    expect(await screens(page)).toEqual(before);
    expect(await node(page, 'cup-6').isVisible()).toBe(true);
    await page.close();
});
it('REPORT-MAP-07 comes back to where a person had moved after coming from a function', async () => {
    const { page } = await open();
    await page.locator('[data-tab=jobs]').click();
    await page.locator('.job', { hasText: '정렬 고르기' }).click();
    await page.getByRole('button', { name: '지도에서 보기' }).click();
    await node(page, 'about').scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    await node(page, 'about').locator('.screen').click();
    await page.goBack();
    await expect.poll(() => tab(page)).toBe('map');
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(before);
    await page.close();
});

it('REPORT-MAP-08 leads from a function to its screen on the map', async () => {
    const { page } = await open();
    await page.locator('[data-tab=jobs]').click();
    await page.locator('.job', { hasText: '상품 구매하기' }).click();
    await page.getByRole('button', { name: '지도에서 보기' }).click();
    expect(await tab(page)).toBe('map');
    const place = await node(page, 'one').boundingBox();
    expect(place?.y).toBeGreaterThanOrEqual(0);
    expect(place?.y).toBeLessThan(700);
    expect(await node(page, 'one').evaluate((e) => e === document.activeElement)).toBe(true);
    await page.close();
});
it('REPORT-MAP-08 unfolds the screens among which the function stands', async () => {
    const states = moreCups(6).states.map((state) => {
        if (state.id !== 'cup-6') return state;
        const [first, ...others] = state.observation.actions;
        if (!first) throw new Error('No control');
        const { href: _href, ...plain } = first;
        const action = { ...plain, id: 'engrave', name: '각인 신청', role: 'button' };
        const actions = [action, first, ...others];
        return { ...state, observation: { ...state.observation, actions } };
    });
    const { page } = await open({ ...moreCups(6), states });
    expect(await node(page, 'cup-6').isVisible()).toBe(false);
    await page.locator('[data-tab=jobs]').click();
    await page.locator('.job', { hasText: '각인' }).click();
    await page.getByRole('button', { name: '지도에서 보기' }).click();
    expect(await node(page, 'cup-6').isVisible()).toBe(true);
    await page.close();
});

it.each<[string, readonly string[], readonly string[]]>([
    ['구매', ['start', 'goods', 'one'], ['상품 구매하기']],
    ['회사', ['start', 'about'], []],
    ['지금 상품 보기', ['start', 'goods'], ['정렬 고르기']],
    ['없는 말', [], []],
])('REPORT-MAP-09 leaves what was searched and the way there: %s', async (term, left, jobs) => {
    const { page } = await open();
    await page.getByRole('searchbox').fill(term);
    expect(await screens(page)).toEqual(left);
    expect(await functions(page)).toEqual(jobs);
    const empty = page.getByText('표시할 항목이 없습니다.');
    expect(await empty.count()).toBe(left.length === 0 ? 1 : 0);
    await page.close();
});

it('REPORT-MAP-10 leaves the functions of one status and the way there', async () => {
    const { page } = await open();
    await page.locator('.chips button', { hasText: '누르지 않음' }).click();
    expect(await screens(page)).toEqual(['start', 'goods', 'one']);
    expect(await functions(page)).toEqual(['상품 구매하기']);
    await page.close();
});
it('REPORT-MAP-10 leaves out other screens even if every function has the status', async () => {
    const gone = /^(?:sort|ask|close|order|order-less)$/u;
    const states = shopView.states
        .filter(({ id }) => id !== 'asking' && id !== 'help-open')
        .map((state) => {
            const { picture, observation } = state;
            const actions = observation.actions.filter(({ id }) => !gone.test(id));
            const spots = (picture?.spots ?? []).filter(({ actionId }) => !gone.test(actionId));
            const kept = picture ? { picture: { ...picture, spots } } : {};
            return { ...state, observation: { ...observation, actions }, ...kept };
        });
    const transitions = shopView.transitions.filter(({ actionId }) => !gone.test(actionId));
    const features = shopView.features.filter(({ actionIds: [id = ''] }) => !gone.test(id));
    const { page } = await open({ ...shopView, states, transitions, features });
    expect(await functions(page)).toEqual(['상품 구매하기']);
    await page.locator('.chips button', { hasText: '누르지 않음' }).click();
    expect(await screens(page)).toEqual(['start', 'goods', 'one']);
    await page.close();
});

it.each([
    [4, 4, []],
    [5, 3, ['같은 형식의 화면 2개 더 보기']],
])('REPORT-MAP-11 folds the products of a list of %i', async (cups, shown, fold) => {
    const { page } = await open(moreCups(cups));
    const products = page.locator('.node', { hasText: '/goods/:id' });
    expect(await products.count()).toBe(cups);
    expect(await products.filter({ visible: true }).count()).toBe(shown);
    expect(await page.locator('.more > details > summary').allTextContents()).toEqual(fold);
    await page.close();
});
it('REPORT-MAP-11 does not take the dialogs of one page for screens of one kind', async () => {
    const names = ['크기', '색상', '배송', '교환', '보증'];
    const asking = shopView.states.find(({ id }) => id === 'asking');
    const step = shopView.transitions.find(({ to }) => to === 'asking');
    if (!asking || !step) throw new Error('No dialog');
    const more = names.map((name, index) => ({
        ...asking,
        id: 'dialog-' + String(index),
        observation: { ...asking.observation, dialogs: [name] },
    }));
    const { page } = await open({
        ...shopView,
        states: [...shopView.states, ...more],
        transitions: [
            ...shopView.transitions,
            ...more.map(({ id }) => ({ ...step, id: 't-' + id, to: id })),
        ],
    });
    expect(await page.locator('.more').count()).toBe(0);
    expect(await screens(page)).toHaveLength(11);
    await page.close();
});
