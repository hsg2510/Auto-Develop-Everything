import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type Locator, type Page } from '@playwright/test';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ReportView } from '@ade/contracts';
import { ReportBundleRenderer } from './index.js';
import { poison } from './testing/hostile.js';
import { sampleView } from './testing/sample.js';
import { shopView } from './testing/shop.js';
import { withSource } from './testing/source.js';

const widths = [1280, 390] as const;
const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
);
let browser: Browser;
let root = '';
beforeAll(async () => {
    browser = await chromium.launch();
    root = await mkdtemp(path.join(tmpdir(), 'ade-reporting-'));
});
afterAll(async () => {
    // On a busy computer the process ends long after the browser is gone.
    const gone = new Promise((resolve) => browser.once('disconnected', resolve));
    await Promise.race([browser.close(), gone]);
    await rm(root, { recursive: true, force: true });
});

function older(view: ReportView): ReportView {
    const { autonomy, insight, run, ...rest } = view;
    expect(insight).toBeDefined();
    const { lifecycle, ...counters } = run;
    expect(autonomy).toBeDefined();
    expect(lifecycle).toBeDefined();
    return {
        ...rest,
        schemaVersion: 1,
        scope: { ...view.scope, policyVersion: 1 },
        run: { ...counters, stopReason: 'Waiting' },
        features: view.features.map(({ roles, ...feature }) => {
            expect(roles).toBeDefined();
            return feature;
        }),
    };
}
async function open(name: string, view: ReportView, width: number) {
    const dir = path.join(root, name);
    await mkdir(path.join(dir, 'evidence'), { recursive: true });
    for (const file of new ReportBundleRenderer().render(view, ['html']))
        await writeFile(path.join(dir, file.name), file.content);
    for (const item of view.evidence) await writeFile(path.join(dir, item.path), image);
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text());
    });
    page.on('request', (request) => {
        if (!request.url().startsWith('file:')) problems.push('Network ' + request.url());
    });
    await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
    return { page, problems };
}
async function textOf(target: Locator): Promise<string> {
    return (await target.textContent()) ?? '';
}
async function expectNoOverflow(page: Page, place: string): Promise<void> {
    const wide = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('main,nav,aside,article')]
            .filter((element) => element.scrollWidth > element.clientWidth + 1)
            .map((element) => element.tagName)
    );
    expect(wide, place).toEqual([]);
}
/** What was recorded about the run lies behind a button of its own. */
async function choose(page: Page, tab: string): Promise<void> {
    const button = page.locator(`[data-tab=${tab}]`);
    if (!(await button.isVisible())) await page.locator('[data-tab=records]').click();
    await button.click();
}
async function unfold(page: Page): Promise<void> {
    for (const more of await page.locator('article details').all())
        if ((await more.getAttribute('open')) === null) await more.locator('>summary').click();
}
/** Every function from the first page and back again. */
async function walkJobs(page: Page): Promise<string[]> {
    const texts: string[] = [];
    await choose(page, 'jobs');
    await unfold(page);
    await expectNoOverflow(page, 'jobs');
    const names = await page.locator('.job strong').allTextContents();
    expect(names.length).toBeGreaterThan(0);
    for (const [index, name] of names.entries()) {
        await unfold(page);
        await page.locator('.job').nth(index).click();
        expect(await textOf(page.locator('article h2'))).toContain(name);
        await unfold(page);
        await expectNoOverflow(page, name);
        texts.push(await textOf(page.locator('article')));
        await page.locator('article .back').first().click();
    }
    return texts;
}
async function walk(page: Page, more: readonly string[] = []): Promise<string[]> {
    await unfold(page);
    await expectNoOverflow(page, 'map');
    const map = await textOf(page.locator('article'));
    const texts = [map, ...(await walkJobs(page))];
    for (const tab of [
        'flow',
        'tree',
        'graph',
        'states',
        'actions',
        'pending',
        'autonomy',
        'insight',
        ...more,
        'evidence',
    ]) {
        await choose(page, tab);
        expect(await page.locator('[aria-pressed=true]').getAttribute('data-tab')).toBe(tab);
        const entries = page.locator('.entry');
        const count = ['flow', 'tree', 'graph', 'states', 'autonomy', 'insight', 'source'].includes(
            tab
        )
            ? await entries.count()
            : 1;
        expect(count).toBeGreaterThan(0);
        for (let index = 0; index < count; index++) {
            if (count > 1) await entries.nth(index).click();
            await unfold(page);
            await expectNoOverflow(page, `${tab} ${String(index)}`);
            texts.push(await textOf(page.locator('article')));
        }
    }
    return texts;
}

for (const width of widths) {
    it(`opens every tab of a version 2 report at ${String(width)} px without errors or overflow`, async () => {
        const { page, problems } = await open('current', sampleView, width);
        const texts = await walk(page);
        const text = texts.join('\n');
        for (const expected of [
            '사용자 직접 로그인',
            '표식 ade-qwerty-2 항목이 정확히 1건 보임',
            '체크포인트 #40',
            '예상과 다름',
            '여기서 막힘',
            '입력 최솟값 미만 “-1”',
            '‘예상 시간’에서 대신 ‘1시간’ 선택',
            '후보 · 확인 전',
            '서버가 보냄',
            '작업은 프로젝트에 속한 것으로 보입니다.',
            'Pretendard 28px',
            '2단계 (처음 찾은 길 5단계)',
        ])
            expect(text).toContain(expected);
        expect(problems).toEqual([]);
        await page.close();
    });
    it(`shows what the code says at ${String(width)} px`, async () => {
        const { page, problems } = await open('source', withSource(), width);
        const texts = await walk(page, ['source']);
        const text = texts.join('\n');
        for (const expected of [
            'src/new-task.tsx:41 · NewTask',
            'POST /api/tasks — server/tasks.ts:18',
            '작업을 만든다 (건너뛰는 테스트)',
            '배포 뒤에 바뀜',
            '‘member’ 또는 ‘admin’ 역할',
            '‘예상 시간’에서 ‘4시간’ 선택',
            '링크가 없는 화면 · 열지 않음',
            '‘export’ 기능 플래그',
            '커밋하지 않은 변경 있음',
            '파일이 많아 일부만 읽음',
            '읽은 코드와 다름',
            'owner_id · integer · users 참조',
            '소스 분석 ↗',
        ])
            expect(text).toContain(expected);
        expect(problems).toEqual([]);
        await page.close();
    });
    it(`shows hostile text literally at ${String(width)} px`, async () => {
        const { page, problems } = await open('hostile', poison(withSource()).view, width);
        const texts = await walk(page, ['source']);
        const text = texts.join('\n');
        expect(text).toContain('</script><img src=x onerror=');
        expect(await page.title()).not.toBe('owned');
        expect(await page.locator('img[src=x]').count()).toBe(0);
        expect(problems).toEqual([]);
        await page.close();
    });
    it(`shows Phase 3 data of a version 1 report as not collected at ${String(width)} px`, async () => {
        const { page, problems } = await open('older', older(sampleView), width);
        await walk(page);
        await choose(page, 'autonomy');
        const notes = await page.locator('.entry em').allTextContents();
        expect(notes).toHaveLength(11);
        expect(new Set(notes)).toEqual(new Set(['미수집']));
        expect(await textOf(page.locator('.bar span'))).toBe('미수집');
        expect(await textOf(page.locator('article'))).toContain('0건이나 성공을 뜻하지 않습니다');
        await choose(page, 'insight');
        const missing = await page.locator('.entry em').allTextContents();
        expect(missing).toEqual(Array.from({ length: 6 }, () => '미수집'));
        await choose(page, 'tree');
        const roles = page.locator('article dl').filter({ hasText: '확인한 역할' });
        expect(await textOf(roles)).toContain('미수집');
        expect(problems).toEqual([]);
        await page.close();
    });
}

it('links a blocked feature to its request, the uncertain attempt and back', async () => {
    const { page } = await open('links', sampleView, 1280);
    const panel = page.locator('article');
    await choose(page, 'tree');
    await panel.getByRole('button', { name: '쓰기 결과 확인 필요' }).click();
    expect(await textOf(panel.locator('h2'))).toBe('사용자 개입 요청');
    const request = panel.locator('[data-id=req-write]');
    expect(await request.evaluate((item) => item === document.activeElement)).toBe(true);
    await request.getByRole('button', { name: 'A06' }).click();
    const attempt = panel.locator('[data-id=try-lost]');
    expect(await attempt.evaluate((item) => item === document.activeElement)).toBe(true);
    expect(await textOf(attempt)).toContain('결과 미확인');
    await attempt.getByRole('button', { name: 'F01' }).click();
    expect(await textOf(panel.locator('h2'))).toBe('작업 만들기');
    await page.getByRole('button', { name: '확인되지 않은 쓰기 2건' }).click();
    expect(await textOf(panel.locator('h2'))).toBe('확인되지 않은 쓰기');
    await page.close();
});
it('names no source for a run that had none, and leads from the code to the feature', async () => {
    const plain = await open('plain', sampleView, 1280);
    expect(await plain.page.locator('[data-tab=source]').count()).toBe(0);
    await plain.page.close();
    const { page } = await open('code', withSource(), 1280);
    const panel = page.locator('article');
    await choose(page, 'tree');
    expect(await textOf(panel)).toContain('코드 · 위치src/new-task.tsx:41 · NewTask');
    await choose(page, 'source');
    await page.locator('.entry', { hasText: '코드에서 찾지 못한 기능' }).click();
    await panel.getByRole('button', { name: '댓글 작성' }).click();
    expect(await textOf(panel.locator('h2'))).toBe('댓글 작성');
    expect(await textOf(panel)).not.toContain('코드 · ');
    await page.close();
});
it('leads from a condition to the attempts and the feature behind it', async () => {
    const { page } = await open('insight', sampleView, 1280);
    const panel = page.locator('article');
    await choose(page, 'insight');
    const rule = panel.locator('[data-id=rule-save]');
    expect(await textOf(rule)).toContain('‘제목’만 빼고 맞춤사용할 수 없음');
    await rule.getByRole('button', { name: 'A02' }).first().click();
    expect(await panel.locator('[data-id=try-open]:focus').count()).toBe(1);
    await choose(page, 'insight');
    await page.locator('.entry', { hasText: '그림 속 조작' }).click();
    const names = await panel.locator('.record h3').allTextContents();
    expect(names).toEqual(['파란 도형 (27%, 40%)', '노란 도형 (80%, 30%)', '빈 영역']);
    const [plan, spot] = await Promise.all([
        panel.locator('.plan').first().boundingBox(),
        panel.locator('.plan i').first().boundingBox(),
    ]);
    expect(((spot?.x ?? 0) - (plan?.x ?? 0)) / (plan?.width ?? 1)).toBeCloseTo(0.12, 1);
    await page.close();
});
it('does not call an observed creation finished while its record is unconfirmed', async () => {
    const { autonomy } = sampleView;
    if (!autonomy) throw new Error('Expected autonomy');
    const view = { ...sampleView, autonomy: { ...autonomy, unresolvedWrites: ['try-save'] } };
    const { page } = await open('unconfirmed', view, 1280);
    await page.getByRole('button', { name: '확인되지 않은 쓰기 1건' }).click();
    const write = await textOf(page.locator('[data-id=try-save]'));
    expect(write).toContain('만든 데이터를 확인하지 못함');
    expect(write).not.toContain('결과 관찰');
    await page.close();
});
it('explains reserved and dispatching attempts as unconfirmed', async () => {
    const { page } = await open('attempts', sampleView, 1280);
    await choose(page, 'actions');
    const reserved = await textOf(page.locator('[data-id=try-reserved]'));
    expect(reserved).toContain('실행 미확인');
    expect(reserved).toContain('실행한 행동으로 세지 않습니다');
    const sending = await textOf(page.locator('[data-id=try-sending]'));
    expect(sending).toContain('전송 여부 미확인');
    await page.close();
});
it('searches inside autonomy records and keeps keyboard focus on the chosen section', async () => {
    const { page } = await open('search', sampleView, 1280);
    await choose(page, 'autonomy');
    await page.getByRole('searchbox').fill('담당자');
    const names = await page.locator('.entry span').allTextContents();
    expect(names).toContain('데이터 요구사항');
    expect(names).not.toContain('병렬 Worker');
    await page.getByRole('searchbox').fill('찾을 수 없는 말');
    expect(await textOf(page.locator('article'))).toBe('표시할 항목이 없습니다.');
    await page.getByRole('searchbox').fill('');
    await page.locator('.entry', { hasText: '시나리오 계획' }).focus();
    await page.keyboard.press('Enter');
    const focused = page.locator('.entry:focus');
    expect(await focused.getAttribute('aria-current')).toBe('true');
    expect(await textOf(focused)).toContain('시나리오 계획');
    await page.close();
});

it('keeps what is typed right after a tab was opened', async () => {
    const { page } = await open('typing', sampleView, 1280);
    await choose(page, 'graph');
    // The browser reports the new address later than the click that caused it.
    await page.evaluate(async () => {
        document.querySelector<HTMLElement>('[data-tab=autonomy]')?.click();
        const search = document.querySelector<HTMLInputElement>('input[type=search]');
        if (!search) throw new Error('No search');
        search.value = '담당자';
        search.dispatchEvent(new Event('input'));
        await new Promise((done) => setTimeout(done, 200));
    });
    expect(await page.getByRole('searchbox').inputValue()).toBe('담당자');
    expect(await page.locator('.entry span').allTextContents()).not.toContain('병렬 Worker');
    await page.close();
});

/** A report without the folder it came from, as somebody receives it in a message. */
async function openAlone(view: ReportView, width: number) {
    const canvas = await browser.newPage({ viewport: { width: 800, height: 1600 } });
    await canvas.setContent('<body style="margin:0;background:#1f5fbf">');
    const picture = await canvas.screenshot({ type: 'webp', quality: 50 });
    await canvas.close();
    const captures = new Map(view.evidence.map(({ id }) => [id, picture]));
    const [file] = new ReportBundleRenderer().render(view, ['html'], captures);
    const dir = await mkdtemp(path.join(root, 'alone-'));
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
for (const width of widths) {
    it(`lists what can be done at ${String(width)} px`, async () => {
        const { page, problems } = await openAlone(shopView, width);
        await choose(page, 'jobs');
        expect(await textOf(page.locator('h1'))).toBe('컵 상점');
        expect(await textOf(page.locator('.lead'))).toContain('할 수 있는 일 4가지');
        expect(await page.locator('.area h3').allTextContents()).toEqual([
            '모든 상품3',
            '도움말1',
            '읽는 화면1',
            '바깥 서비스로 가는 링크1',
            '아직 열지 않은 화면1',
        ]);
        const rows = await page.locator('.job').allInnerTexts();
        expect(rows.map((row) => row.split(/\s*\n\s*/u))).toEqual([
            ['정렬 고르기', '모든 상품 화면', '아직 안 해 봄'],
            ['상품 구매하기', '상품 화면', '누르지 않음'],
            ['상품 문의하기', '상품 화면', '확인함'],
            ['주문 방법 펼쳐 보기', '도움말 화면', '확인함'],
        ]);
        // The numbers of the run are no part of what the service offers.
        expect(await page.locator('#run').isVisible()).toBe(false);
        await expectNoOverflow(page, 'overview');
        expect(problems).toEqual([]);
        await page.close();
    });
    it(`tells one function in a few pictures at ${String(width)} px`, async () => {
        const { page, problems } = await openAlone(shopView, width);
        const panel = page.locator('article');
        await choose(page, 'jobs');
        await page.locator('.job', { hasText: '상품 문의하기' }).click();
        expect(await panel.locator('.how strong').allTextContents()).toEqual([
            '모든 상품에서 ‘파란 컵 보기’ 클릭',
            '파란 컵에서 ‘문의’ 클릭',
            '‘문의하기’ 화면이 열림',
        ]);
        expect(await panel.locator('.how .shot img').count()).toBe(3);
        expect(await panel.locator('.how .ring').count()).toBe(2);
        await expectNoOverflow(page, 'function');
        await panel.locator('.turn button').last().click();
        await page.goBack();
        await page.goBack();
        await expect.poll(() => page.locator('.job').count()).toBe(4);
        await page.locator('.job', { hasText: '상품 구매하기' }).click();
        const stop = await textOf(panel.locator('.how .stop'));
        expect(stop).toBe('누르지 않음돈이 오갈 수 있어 누르지 않았습니다.');
        expect(problems).toEqual([]);
        await page.close();
    });
    it(`shows from where, by what and to where at ${String(width)} px`, async () => {
        const { page, problems } = await openAlone(shopView, width);
        const panel = page.locator('article');
        await choose(page, 'flow');
        expect(await textOf(panel.locator('h2'))).toBe('전체 흐름');
        const start = panel.locator('.flow[data-id=start]');
        expect(await textOf(start.locator('.from strong'))).toBe('1. 컵 가게');
        const [first, ...others] = await start.locator('.step').allInnerTexts();
        expect(first?.split(/\s*\n\s*/u)).toEqual([
            '클릭 상품',
            '↓',
            '2. 모든 상품',
            '컵과 접시',
            '/goods · 기능 3',
            '같은 곳으로 가는 곳: ‘지금 상품 보기’',
        ]);
        expect(others).toHaveLength(2);
        // Going back to how it was is no feature. The text that unfolds is one.
        const help = panel.locator('.flow[data-id=help] .step');
        expect(await help.allInnerTexts()).toHaveLength(1);
        // The control itself, which now closes the text, is no news.
        expect(await textOf(help)).toBe('클릭 주문 방법 +↓나타남: 배송 안내');
        await expectNoOverflow(page, 'story');
        const broken = await page.evaluate(async () => {
            const images = [...document.querySelectorAll('img')];
            for (const image of images) image.loading = 'eager';
            await Promise.all(images.map(async (image) => image.decode()));
            return images.filter((image) => image.naturalWidth !== 800).length;
        });
        expect(broken).toBe(0);
        expect(problems).toEqual([]);
        await page.close();
    });
}
it('finds a function by the words on the page and leaves only one kind of them', async () => {
    const { page } = await openAlone(shopView, 1280);
    const names = () => page.locator('.task strong').allTextContents();
    await page.getByRole('searchbox').fill('지금 상품');
    expect(await names()).toEqual(['정렬 고르기']);
    expect(await textOf(page.locator('.task small').first())).toBe('찾은 말: 지금 상품 보기');
    await page.getByRole('searchbox').fill('');
    const seen = page.locator('.chips').getByRole('button', { name: '확인함' });
    await seen.click();
    expect(await names()).toEqual(['상품 문의하기', '주문 방법 펼쳐 보기']);
    expect(await seen.getAttribute('aria-pressed')).toBe('true');
    await seen.click();
    expect(await names()).toHaveLength(4);
    await page.close();
});
it('leads from a screen to the function of a control and from there to its records', async () => {
    const { page } = await openAlone(shopView, 1280);
    const panel = page.locator('article');
    await choose(page, 'flow');
    await page.locator('.entry', { hasText: '도움말' }).click();
    await panel.locator('.item').getByRole('button', { name: '주문 방법' }).first().click();
    expect(await textOf(panel.locator('h2'))).toBe('주문 방법 펼쳐 보기확인함');
    await panel.locator('summary', { hasText: '탐색 기록과 근거' }).click();
    await panel.locator('details').getByRole('button', { name: '주문 방법' }).first().click();
    expect(await page.locator('[aria-pressed=true]').getAttribute('data-tab')).toBe('tree');
    expect(await page.locator('#run').isVisible()).toBe(true);
    await page.close();
});
it('marks every control in the picture of a screen and leads to its description', async () => {
    const { page, problems } = await openAlone(shopView, 1440);
    const panel = page.locator('article');
    await choose(page, 'flow');
    await panel.getByRole('button', { name: '2. 모든 상품' }).first().click();
    expect(await textOf(panel.locator('h2'))).toBe('모든 상품');
    expect(await textOf(panel.locator('.way'))).toBe('컵 가게‘상품’ 클릭 →모든 상품');
    // The shared menu was described on the first screen and has no number here.
    const pins = panel.locator('.pin');
    const labels = await pins.evaluateAll((all) =>
        all.map((pin) => pin.getAttribute('aria-label'))
    );
    expect(labels).toEqual(['1. 파란 컵 보기', '2. 빨간 컵 보기', '3. 정렬 · 이름순']);
    const [sheet, pin] = await Promise.all([
        panel.locator('.capture .shot').boundingBox(),
        pins.first().boundingBox(),
    ]);
    if (!sheet || !pin) throw new Error('No picture');
    // The control is at 40, 420 of a picture that is 800 wide.
    expect((pin.x - sheet.x) / sheet.width).toBeCloseTo(40 / 800, 2);
    expect((pin.y - sheet.y) / sheet.width).toBeCloseTo(420 / 800, 2);
    await pins.nth(2).click();
    expect(await textOf(panel.locator('.item.chosen'))).toContain(
        '정렬 · 이름순선택아직 실행하지 않음'
    );
    await panel.locator('.item .mark', { hasText: '1' }).click();
    expect(await panel.locator('.pin.chosen').getAttribute('aria-label')).toBe('1. 파란 컵 보기');
    await panel.getByRole('button', { name: '파란 컵 화면 열기' }).click();
    expect(await textOf(panel.locator('.lists'))).toContain('구매클릭실행하지 않음 · 외부 영향');
    await panel.getByRole('button', { name: '← 전체 흐름' }).click();
    expect(await textOf(panel.locator('h2'))).toBe('전체 흐름');
    expect(problems).toEqual([]);
    await page.close();
});
it('finds a screen by the name of a control on it', async () => {
    const { page } = await openAlone(shopView, 1280);
    await choose(page, 'flow');
    await page.getByRole('searchbox').fill('구매');
    const names = await page.locator('aside .entry').allInnerTexts();
    expect(names.map((name) => name.replaceAll(/\s+/gu, ' '))).toEqual([
        '전체 흐름',
        '3 파란 컵 /goods/:id',
    ]);
    await page.close();
});
it('shows the map of a run without captures', async () => {
    const { page, problems } = await open('blind', sampleView, 1280);
    await choose(page, 'flow');
    expect(await page.locator('.shot.none').count()).toBeGreaterThan(0);
    expect(await textOf(page.locator('article'))).toContain('새 작업 만들기');
    expect(problems).toEqual([]);
    await page.close();
});

it('finds the changed part again when something further up has grown as well', async () => {
    const grown = shopView.states.map((state) => {
        const { picture } = state;
        if (state.id !== 'help-open' || !picture) return state;
        // The start of the page stays. Everything from the last link of the menu on moves down.
        const spots = picture.spots.map((s) => (s.y < 300 ? s : { ...s, y: s.y + 90 }));
        return { ...state, picture: { ...picture, spots } };
    });
    const tops: number[] = [];
    for (const view of [shopView, { ...shopView, states: grown }]) {
        const { page } = await openAlone(view, 1280);
        await choose(page, 'flow');
        const after = page.locator('.flow[data-id=help] .step>.shot');
        const top = await after.locator('img').evaluate((e) => Number.parseFloat(e.style.top));
        const ratio = await after.evaluate((e) => e.style.aspectRatio.split('/').map(Number));
        tops.push((top / 100) * (ratio[1] ?? 0));
        await page.close();
    }
    const [before = 0, after = 0] = tops;
    expect(before - after).toBeCloseTo(90, 1);
});
it('leaves out characters that only the font of the website can draw', async () => {
    const states = shopView.states.map((state) => {
        const actions = state.observation.actions.map((action) =>
            action.id === 'order'
                ? { ...action, name: '\u{E032}주문 방법', context: 'section / article 배송' }
                : action
        );
        return { ...state, observation: { ...state.observation, actions } };
    });
    const { page } = await openAlone({ ...shopView, states }, 1280);
    await choose(page, 'flow');
    const cause = page.locator('.flow[data-id=help] .cause');
    expect(await textOf(cause.locator('p'))).toBe('클릭 주문 방법');
    expect(await textOf(cause.locator('small'))).toBe('배송');
    await page.close();
});
