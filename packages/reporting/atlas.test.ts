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
const functions = async (page: Page) => page.locator('.node .task strong').allTextContents();
/** The way to a screen with what was pressed on it. */
const edge = (page: Page, id: string) =>
    page.locator('.hop', { has: node(page, id) }).locator('.edge');
const side = (page: Page) => page.locator('.side');
async function pick(page: Page, id: string): Promise<Locator> {
    await node(page, id).locator('.screen').click();
    return side(page);
}
const boxOf = async (target: Locator) => (await target.boundingBox()) ?? fail();
const offset = async (page: Page) =>
    page.locator('.canvas').evaluate((frame) => [frame.scrollLeft, frame.scrollTop]);
const zoomOf = async (page: Page) =>
    Number.parseInt((await page.locator('.zoom output').textContent()) ?? '', 10);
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
    // Only the map itself may be wider. It has its own scroll bars.
    const cut = await page.locator('article *').evaluateAll(
        (all) =>
            all.filter((item) => {
                const { right, width: size } = item.getBoundingClientRect();
                return item.closest('.tree') === null && size > 0 && right > innerWidth;
            }).length
    );
    expect(cut).toBe(0);
    expect(problems).toEqual([]);
    await page.close();
});

it('REPORT-MAP-04 shows what was pressed and what opened for every way', async () => {
    const { page } = await open();
    const pressed = edge(page, 'help').locator('.pressed');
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
        expect(await edge(page, id).locator('.pressed .shot .ring').count(), id).toBe(1);
        expect(await shown(edge(page, id).locator('.pressed img'))).toBe('shot-' + from);
        expect(await shown(node(page, id).locator('.screen img'))).toBe('shot-' + id);
    }
    expect(await edge(page, 'start').count()).toBe(0);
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
    expect(await edge(page, 'help').textContent()).toBe('클릭 도움말');
    expect(await edge(page, 'help').locator('.shot').count()).toBe(0);
    await pick(page, 'help');
    const pressed = side(page).locator('.pressed');
    expect(await shown(pressed.locator('.shot img'))).toBe('shot-start');
    expect(await pressed.locator('.ring').count()).toBe(0);
    expect(await pressed.textContent()).toContain('캡처에 누른 위치가 보이지 않음');
    await pick(page, 'about');
    expect(await side(page).textContent()).not.toContain('보이지 않음');
    await page.close();
});

it('REPORT-MAP-05 shows each function with its status and its place on the screen', async () => {
    const { page } = await open();
    await pick(page, 'one');
    const rows = side(page).locator('.job');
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
    await pick(page, 'one');
    const row = side(page).locator('.job', { hasText: '문의' });
    expect(await shown(row.locator('img'))).toBe('shot-one');
    await page.close();
});
it('REPORT-MAP-05 names the functions that are listed on another screen', async () => {
    const { page } = await open(moreCups(3));
    await pick(page, 'cup-2');
    const cup = side(page).locator('.leaves');
    expect(await cup.locator('h4').allTextContents()).toEqual(['다른 화면과 같은 기능']);
    expect(await cup.locator('.link').allTextContents()).toEqual([
        '상품 구매하기',
        '상품 문의하기',
    ]);
    await pick(page, 'asking');
    const dialog = side(page).locator('.leaves');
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
    const plain = shopView.states.find(({ id }) => id === 'about');
    if (!plain) throw new Error('No page');
    const apart = Array.from({ length: 6 }, (_, index) => {
        const name = 'apart-' + String(index);
        const url = plain.observation.url.replace('about', name);
        const observation = { ...plain.observation, url, title: name, headings: [name] };
        return { ...plain, id: name, template: '/' + name, instances: [url], observation };
    });
    const { page } = await open({ ...shopView, states: [...known, ...apart] });
    const first = await pick(page, 'start');
    expect(await first.locator('.job', { hasText: '로그인' }).count()).toBe(1);
    await pick(page, 'about');
    const about = side(page).locator('.leaves');
    expect(await about.locator('.link', { hasText: '로그인' }).count()).toBe(0);
    expect(await about.locator('h4').textContent()).toBe('읽는 화면');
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
    await pick(page, 'about');
    const leaves = side(page).locator('.leaves');
    expect(await leaves.locator('h4').textContent()).toBe('읽는 화면');
    expect(await leaves.locator('p').allTextContents()).toEqual(headings.slice(2, 6));
    await page.close();
});

it('REPORT-MAP-06 keeps the flow and all names without captures', async () => {
    const states = shopView.states.map(({ picture, ...state }) => {
        expect(picture).toBeDefined();
        return { ...state, evidenceIds: [] };
    });
    const transitions = shopView.transitions.map((step) => ({ ...step, evidenceIds: [] }));
    const { page, problems } = await open({ ...shopView, states, transitions, evidence: [] });
    expect(await screens(page)).toHaveLength(6);
    const help = node(page, 'help');
    expect(await help.locator('.screen').textContent()).toContain('캡처 없음5. 도움말');
    expect(await edge(page, 'help').locator('p').textContent()).toBe('클릭 도움말');
    await pick(page, 'help');
    expect(await side(page).textContent()).not.toContain('보이지 않음');
    expect(problems).toEqual([]);
    await page.close();
});

it.each([
    ['.side .more-about', 'flow', '도움말'],
    ['.node[data-id=help] .task', 'jobs', '주문 방법 펼쳐 보기확인함'],
])('REPORT-MAP-07 opens %s and comes back to the same place', async (target, name, title) => {
    const { page } = await open(shopView, 700);
    await page.getByRole('button', { name: '확대' }).click();
    await page.getByRole('button', { name: '확대' }).click();
    const side = await pick(page, 'help');
    await page.locator('.canvas').evaluate((frame) => {
        frame.scrollTo(180, 100);
    });
    const before = [await offset(page), await zoomOf(page)];
    expect(before[0]).toEqual([180, 100]);
    await page.locator(target).dispatchEvent('click');
    expect(await tab(page)).toBe(name);
    expect(await page.locator('article h2').textContent()).toBe(title);
    await page.goBack();
    await expect.poll(() => tab(page)).toBe('map');
    await expect.poll(async () => [await offset(page), await zoomOf(page)]).toEqual(before);
    expect(await side.locator('h3').textContent()).toBe('5. 도움말');
    await page.close();
});

it('REPORT-MAP-07 comes back to the search and to what was unfolded', async () => {
    const { page } = await open(moreCups(6));
    await page.getByRole('searchbox').fill('컵');
    await page.locator('.more summary').click();
    const before = await screens(page);
    await pick(page, 'cup-6');
    await side(page).locator('.more-about').click();
    await page.goBack();
    await expect.poll(() => tab(page)).toBe('map');
    expect(await page.getByRole('searchbox').inputValue()).toBe('컵');
    expect(await screens(page)).toEqual(before);
    expect(await node(page, 'cup-6').isVisible()).toBe(true);
    await page.close();
});
it('REPORT-MAP-07 comes back to where a person had moved after coming from a function', async () => {
    const { page } = await open(shopView, 700);
    await page.locator('[data-tab=jobs]').click();
    await page.locator('.job', { hasText: '정렬 고르기' }).click();
    await page.getByRole('button', { name: '지도에서 보기' }).click();
    await node(page, 'about').scrollIntoViewIfNeeded();
    await pick(page, 'about');
    await side(page).locator('.more-about').scrollIntoViewIfNeeded();
    const before = await offset(page);
    await side(page).locator('.more-about').click();
    await page.goBack();
    await expect.poll(() => tab(page)).toBe('map');
    await expect.poll(() => offset(page)).toEqual(before);
    await page.close();
});

it('REPORT-MAP-08 leads from a function to its screen on the map', async () => {
    const { page } = await open();
    await page.locator('[data-tab=jobs]').click();
    await page.locator('.job', { hasText: '상품 구매하기' }).click();
    await page.getByRole('button', { name: '지도에서 보기' }).click();
    expect(await tab(page)).toBe('map');
    const [place, frame] = [await boxOf(node(page, 'one')), await boxOf(page.locator('.canvas'))];
    expect(place.x).toBeGreaterThanOrEqual(frame.x);
    expect(place.x + place.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(place.y).toBeGreaterThanOrEqual(Math.max(0, frame.y));
    expect(place.y).toBeLessThan(700);
    expect(await side(page).locator('h3').textContent()).toBe('3. 파란 컵');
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

it('REPORT-MAP-12 puts every screen to the right of the one that leads there', async () => {
    const { page } = await open();
    const ids = ['start', 'goods', 'one', 'asking', 'help', 'about'];
    const boxes = await Promise.all(ids.map(async (id) => boxOf(node(page, id))));
    const [start, goods, one, asking, help, about] = boxes;
    if (!start || !goods || !one || !asking || !help || !about) throw new Error('No screen');
    for (const [from, to] of [
        [start, goods],
        [goods, one],
        [one, asking],
    ] as const) {
        expect(to.x).toBeGreaterThan(from.x + from.width);
        expect(to.y).toBeCloseTo(from.y, 0);
    }
    expect([help.x, about.x]).toEqual([goods.x, goods.x]);
    expect(help.y).toBeGreaterThanOrEqual(goods.y + goods.height);
    expect(about.y).toBeGreaterThanOrEqual(help.y + help.height);
    await page.close();
});

/** The shop with further pages, each of another kind, to which the first page leads. */
function wide(count: number): ReportView {
    const about = shopView.states.find(({ id }) => id === 'about') ?? fail();
    const step = shopView.transitions.find(({ to }) => to === 'about') ?? fail();
    const names = Array.from({ length: count - 3 }, (_, index) => 'page-' + String(index));
    const more = names.map((name) => {
        const url = about.observation.url.replace('about', name);
        const observation = { ...about.observation, url, title: name, headings: [name] };
        return { ...about, id: name, template: '/' + name, instances: [url], observation };
    });
    const steps = names.map((to) => ({ ...step, id: 't-' + to, to }));
    return {
        ...shopView,
        states: [...shopView.states, ...more],
        transitions: [...shopView.transitions, ...steps],
    };
}
it.each([
    [6, [6]],
    [7, [6, 1]],
    [13, [6, 6, 1]],
    [40, [10, 10, 10, 10]],
])('REPORT-MAP-12 puts %i screens after one into lanes of %j', async (count, lanes) => {
    const { page } = await open(wide(count));
    // Two of the screens of the shop come later, after another one.
    const found = await screens(page);
    const ids = found.filter((id) => !/^(?:start|one|asking)$/u.test(id ?? ''));
    expect(ids).toHaveLength(count);
    const boxes = await Promise.all(ids.map(async (id) => boxOf(node(page, id ?? ''))));
    const columns = [...Map.groupBy(boxes, ({ x }) => Math.round(x)).values()];
    expect(columns.map(({ length }) => length)).toEqual(lanes);
    for (const column of columns)
        for (const [index, box] of column.slice(1).entries()) {
            const above = column[index] ?? fail();
            expect(box.y).toBeGreaterThanOrEqual(above.y + above.height);
        }
    const all = await page
        .locator('.node')
        .evaluateAll((nodes) =>
            nodes
                .map((item) => item.getBoundingClientRect())
                .map((r) => [r.x, r.y, r.right, r.bottom])
        );
    const over = all.filter(([x = 0, y = 0, right = 0, bottom = 0], index) =>
        all.some(
            ([left = 0, top = 0, end = 0, low = 0], other) =>
                other > index && left < right && end > x && top < bottom && low > y
        )
    );
    expect(over).toEqual([]);
    await page.close();
});

/** The shop with further buttons on the page about the company. */
function busy(count: number): ReportView {
    const states = shopView.states.map((state) => {
        if (state.id !== 'about') return state;
        const more = ['견학', '채용', '후원', '제휴', '기부', '봉사']
            .slice(0, count)
            .map((name, index) => ({
                ...menuAction(),
                id: 'more-' + String(index),
                name: name + ' 신청',
                role: 'button',
            }));
        const actions = [...state.observation.actions, ...more];
        return { ...state, observation: { ...state.observation, actions } };
    });
    return { ...shopView, states };
}
it('REPORT-MAP-13 has nothing but the picture, the name and the functions on a card', async () => {
    const { page } = await open();
    const card = node(page, 'one');
    expect(await card.locator('.shot').count()).toBe(1);
    expect(await card.locator('.task').allTextContents()).toEqual([
        '상품 구매하기누르지 않음',
        '상품 문의하기확인함',
    ]);
    expect(await node(page, 'about').textContent()).toBe('6. 회사 소개/about');
    await page.close();
});
it.each([
    [5, 5, []],
    [6, 4, ['나머지 2개 보기']],
])('REPORT-MAP-13 shows of %i functions %i on the card', async (count, shown, rest) => {
    const { page } = await open(busy(count));
    const card = node(page, 'about');
    expect(await card.locator('.task').count()).toBe(shown);
    expect(await card.locator('.rest').allTextContents()).toEqual(rest);
    if (rest.length > 0) {
        await card.locator('.rest').click();
        expect(await side(page).locator('.job').count()).toBe(count);
        await page.getByRole('searchbox').fill('신청');
        expect(await card.locator('.task').count()).toBe(count);
        await page.getByRole('searchbox').fill('');
        await page.locator('.chips button', { hasText: '아직 안 해 봄' }).click();
        expect(await card.locator('.task').count()).toBe(count);
        expect(await card.locator('.rest').count()).toBe(0);
    }
    await page.close();
});

const colors = async (page: Page, id: string) =>
    page
        .locator('li', { has: page.locator(`:scope > .hop > .node[data-id="${id}"]`) })
        .evaluate((item) => getComputedStyle(item, '::before').borderBottomColor);
it('REPORT-MAP-14 opens a screen beside the map and marks the way there', async () => {
    const { page, problems } = await open();
    const plain = await colors(page, 'help');
    expect(await colors(page, 'one')).toBe(plain);
    const panel = await pick(page, 'one');
    expect(await panel.locator('h3').textContent()).toBe('3. 파란 컵');
    expect(await shown(panel.locator('.shot img').first())).toBe('shot-one');
    const [frame, beside] = [await boxOf(page.locator('.canvas')), await boxOf(panel)];
    expect(beside.x).toBeGreaterThanOrEqual(frame.x + frame.width);
    const place = await boxOf(node(page, 'one'));
    expect(place.x + place.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
    const strong = await colors(page, 'one');
    expect(strong).not.toBe(plain);
    expect(await colors(page, 'goods')).toBe(strong);
    expect(await colors(page, 'help')).toBe(plain);
    await pick(page, 'help');
    expect(await panel.locator('h3').textContent()).toBe('5. 도움말');
    expect(await colors(page, 'one')).toBe(plain);
    await panel.getByRole('button', { name: '닫기' }).click();
    expect(await panel.count()).toBe(0);
    expect(await colors(page, 'help')).toBe(plain);
    await pick(page, 'one');
    await page.keyboard.press('Escape');
    expect(await panel.count()).toBe(0);
    const focused = node(page, 'one').locator('.screen');
    expect(await focused.evaluate((button) => button === document.activeElement)).toBe(true);
    expect(problems).toEqual([]);
    await page.close();
});
it('REPORT-MAP-14 leads to screens to which no line is drawn', async () => {
    const step = shopView.transitions.find(({ actionId }) => actionId === 'go-help') ?? fail();
    const back = { ...step, id: 't-back', from: 'one' };
    const { page } = await open({ ...shopView, transitions: [...shopView.transitions, back] });
    await pick(page, 'one');
    const next = side(page).locator('.next .link');
    expect(await next.allTextContents()).toEqual(['4. 문의하기', '5. 도움말']);
    await next.last().click();
    expect(await side(page).locator('h3').textContent()).toBe('5. 도움말');
    // The search leaves out the page to which the panel leads.
    await page.getByRole('searchbox').fill('구매');
    expect(await side(page).count()).toBe(0);
    await pick(page, 'one');
    await side(page).locator('.next .link').last().click();
    expect(await side(page).locator('h3').textContent()).toBe('5. 도움말');
    expect(await page.getByRole('searchbox').inputValue()).toBe('');
    expect(await screens(page)).toHaveLength(6);
    await page.close();
});
it('REPORT-MAP-14 opens a screen at the bottom of a narrow window', async () => {
    const { page } = await open(shopView, 390);
    await pick(page, 'start');
    const panel = await boxOf(side(page));
    expect(panel.y + panel.height).toBeCloseTo(900, 0);
    expect(panel.y).toBeGreaterThan(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.close();
});

it.each([1280, 900, 390])('REPORT-MAP-15 starts legible at %i px and fits all', async (width) => {
    const { page } = await open(moreCups(9), width);
    expect(await zoomOf(page)).toBeGreaterThanOrEqual(70);
    expect(await zoomOf(page)).toBeLessThanOrEqual(100);
    await page.getByRole('button', { name: '전체 보기' }).click();
    const scroll = await page
        .locator('.canvas')
        .evaluate((f) => [f.scrollWidth - f.clientWidth, f.scrollHeight - f.clientHeight]);
    if ((await zoomOf(page)) > 20) expect(Math.max(...scroll)).toBeLessThanOrEqual(1);
    expect(await zoomOf(page)).toBeGreaterThanOrEqual(20);
    await page.close();
});
it('REPORT-MAP-15 changes the size in steps and within limits', async () => {
    const { page } = await open();
    const start = await zoomOf(page);
    const size = await boxOf(node(page, 'start'));
    await page.getByRole('button', { name: '축소' }).click();
    expect(await zoomOf(page)).toBe(start - 10);
    const smaller = await boxOf(node(page, 'start'));
    expect(smaller.width / size.width).toBeCloseTo((start - 10) / start, 1);
    for (let i = 0; i < 12; i++) await page.getByRole('button', { name: '축소' }).click();
    expect(await zoomOf(page)).toBe(20);
    for (let i = 0; i < 20; i++) await page.getByRole('button', { name: '확대' }).click();
    expect(await zoomOf(page)).toBe(200);
    await page.close();
});
it('REPORT-MAP-15 keeps the card under the pointer when the wheel changes the size', async () => {
    const { page } = await open(wide(13), 900);
    await page.locator('.canvas').evaluate((frame) => {
        frame.scrollTo(300, 0);
    });
    const before = await boxOf(node(page, 'goods'));
    const start = await zoomOf(page);
    await page.mouse.move(before.x + 1, before.y + 1);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(() => zoomOf(page)).toBeGreaterThan(start);
    const after = await boxOf(node(page, 'goods'));
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2);
    await page.close();
});
it('REPORT-MAP-15 moves the map without pressing the card that is held', async () => {
    const { page } = await open(shopView, 700);
    const card = await boxOf(node(page, 'start').locator('.shot'));
    const [x, y] = [Math.round(card.x) + 90, Math.round(card.y) + 40];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 30, y, { steps: 3 });
    await page.mouse.move(x - 80, y, { steps: 3 });
    await page.mouse.up();
    expect(await offset(page)).toEqual([80, 0]);
    expect(await side(page).count()).toBe(0);
    // The next press is one again.
    await pick(page, 'start');
    expect(await side(page).count()).toBe(1);
    await page.close();
});
it('REPORT-MAP-15 lets the map go when the button was released outside of it', async () => {
    const { page } = await open(shopView, 700);
    const frame = await boxOf(page.locator('.canvas'));
    await page.mouse.move(frame.x + 300, frame.y + 3);
    await page.mouse.down();
    await page.mouse.move(frame.x + 300, frame.y - 60);
    await page.mouse.up();
    await page.mouse.move(frame.x + 300, frame.y + 200);
    await page.mouse.move(frame.x + 100, frame.y + 200, { steps: 4 });
    expect(await offset(page)).toEqual([0, 0]);
    await page.close();
});

it.each([
    ['the size was changed', '확대'],
    ['the page was pressed', ''],
])('REPORT-MAP-14 closes the panel with the escape key after %s', async (_case, button) => {
    const { page } = await open();
    await pick(page, 'one');
    expect(await side(page).evaluate((panel) => panel === document.activeElement)).toBe(true);
    await (button === ''
        ? page.locator('h1').click()
        : page.getByRole('button', { name: button }).click());
    await page.keyboard.press('Escape');
    expect(await side(page).count()).toBe(0);
    await page.close();
});
it('REPORT-MAP-14 gives the focus back to the card when the panel is closed', async () => {
    const { page } = await open();
    await pick(page, 'one');
    await page.getByRole('button', { name: '닫기' }).click();
    const card = node(page, 'one').locator('.screen');
    expect(await card.evaluate((button) => button === document.activeElement)).toBe(true);
    await page.close();
});
it('REPORT-MAP-14 does not open the panel again after a search or a status', async () => {
    const { page } = await open();
    await page.locator('[data-tab=jobs]').click();
    await page.locator('.job', { hasText: '상품 구매하기' }).click();
    await page.getByRole('button', { name: '지도에서 보기' }).click();
    expect(await side(page).count()).toBe(1);
    const held = page.locator('.chips button', { hasText: '누르지 않음' });
    await held.click();
    expect(await side(page).count()).toBe(0);
    await held.click();
    expect(await screens(page)).toHaveLength(6);
    expect(await side(page).count()).toBe(0);
    await page.close();
});

it('REPORT-MAP-07 keeps the status and the place in the panel, also after going forward', async () => {
    const { page } = await open();
    await page.locator('.chips button', { hasText: '누르지 않음' }).click();
    await pick(page, 'one');
    const down = async () => side(page).evaluate((panel) => panel.scrollTop);
    await side(page).evaluate((panel) => {
        panel.scrollTo(0, 60);
    });
    expect(await down()).toBe(60);
    await side(page).locator('.more-about').dispatchEvent('click');
    for (const step of ['goBack', 'goForward', 'goBack'] as const) {
        await page[step]();
        await expect.poll(() => tab(page)).toBe(step === 'goBack' ? 'map' : 'flow');
    }
    await expect.poll(down).toBe(60);
    expect(await screens(page)).toEqual(['start', 'goods', 'one']);
    expect(await page.locator('.chips [aria-pressed=true]').textContent()).toContain('누르지 않음');
    await page.close();
});

it('REPORT-MAP-05 joins screens without a way in by no line, not even unfolded', async () => {
    const plain = shopView.states.find(({ id }) => id === 'about') ?? fail();
    const lost = Array.from({ length: 6 }, (_, index) => {
        const url = plain.observation.url.replace('about', 'lost/' + String(index));
        const title = '잃은 화면 ' + String(index);
        const observation = { ...plain.observation, url, title, headings: [title] };
        return {
            ...plain,
            id: 'lost-' + String(index),
            template: '/lost/:id',
            instances: [url],
            observation,
        };
    });
    const { page } = await open({ ...shopView, states: [...shopView.states, ...lost] });
    await page.locator('.more summary').click();
    const start = await boxOf(node(page, 'start'));
    for (const { id } of lost) {
        const box = await boxOf(node(page, id));
        expect(Math.abs(box.x - start.x)).toBeLessThan(1);
        const lines = await page
            .locator('li', { has: page.locator(`:scope > .hop > .node[data-id="${id}"]`) })
            .last()
            .evaluate((item) =>
                ['::before', '::after'].map((part) => {
                    const { content, display } = getComputedStyle(item, part);
                    return content !== 'none' && display !== 'none';
                })
            );
        expect(lines, id).toEqual([false, false]);
    }
    await page.close();
});

it('REPORT-MAP-16 prints the map in legible size on a narrow page', async () => {
    const { page } = await open(wide(13));
    await page.getByRole('button', { name: '전체 보기' }).click();
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 700, height: 1000 });
    const boxes = await page
        .locator('.node')
        .evaluateAll((all) =>
            all
                .map((item) => item.getBoundingClientRect())
                .map(({ width, right }) => [width, right])
        );
    for (const [width = 0, right = 0] of boxes) {
        expect(width).toBeCloseTo(316, 0);
        expect(right).toBeLessThanOrEqual(700);
    }
    const [start, goods] = [await boxOf(node(page, 'start')), await boxOf(node(page, 'goods'))];
    expect(goods.y).toBeGreaterThanOrEqual(start.y + start.height);
    expect(goods.x).toBeGreaterThan(start.x);
    expect(await edge(page, 'goods').locator('.shot').isVisible()).toBe(true);
    await page.close();
});
