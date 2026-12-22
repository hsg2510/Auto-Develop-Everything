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
    await browser.close();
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
async function walk(page: Page, more: readonly string[] = []): Promise<string[]> {
    const texts: string[] = [];
    for (const tab of [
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
        await page.locator(`[data-tab=${tab}]`).click();
        expect(await page.locator('[aria-pressed=true]').getAttribute('data-tab')).toBe(tab);
        const entries = page.locator('.entry');
        const count = ['tree', 'graph', 'states', 'autonomy', 'insight', 'source'].includes(tab)
            ? await entries.count()
            : 1;
        expect(count).toBeGreaterThan(0);
        for (let index = 0; index < count; index++) {
            if (count > 1) await entries.nth(index).click();
            for (const summary of await page.locator('article summary').all())
                await summary.click();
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
        await page.locator('[data-tab=autonomy]').click();
        const notes = await page.locator('.entry em').allTextContents();
        expect(notes).toHaveLength(11);
        expect(new Set(notes)).toEqual(new Set(['미수집']));
        expect(await textOf(page.locator('.bar span'))).toBe('미수집');
        expect(await textOf(page.locator('article'))).toContain('0건이나 성공을 뜻하지 않습니다');
        await page.locator('[data-tab=insight]').click();
        const missing = await page.locator('.entry em').allTextContents();
        expect(missing).toEqual(Array.from({ length: 6 }, () => '미수집'));
        await page.locator('[data-tab=tree]').click();
        const roles = page.locator('article dl').filter({ hasText: '확인한 역할' });
        expect(await textOf(roles)).toContain('미수집');
        expect(problems).toEqual([]);
        await page.close();
    });
}

it('links a blocked feature to its request, the uncertain attempt and back', async () => {
    const { page } = await open('links', sampleView, 1280);
    const panel = page.locator('article');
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
    expect(await textOf(panel)).toContain('코드 · 위치src/new-task.tsx:41 · NewTask');
    await page.locator('[data-tab=source]').click();
    await page.locator('.entry', { hasText: '코드에서 찾지 못한 기능' }).click();
    await panel.getByRole('button', { name: '댓글 작성' }).click();
    expect(await textOf(panel.locator('h2'))).toBe('댓글 작성');
    expect(await textOf(panel)).not.toContain('코드 · ');
    await page.close();
});
it('leads from a condition to the attempts and the feature behind it', async () => {
    const { page } = await open('insight', sampleView, 1280);
    const panel = page.locator('article');
    await page.locator('[data-tab=insight]').click();
    const rule = panel.locator('[data-id=rule-save]');
    expect(await textOf(rule)).toContain('‘제목’만 빼고 맞춤사용할 수 없음');
    await rule.getByRole('button', { name: 'A02' }).first().click();
    expect(await panel.locator('[data-id=try-open]:focus').count()).toBe(1);
    await page.locator('[data-tab=insight]').click();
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
    await page.locator('[data-tab=actions]').click();
    const reserved = await textOf(page.locator('[data-id=try-reserved]'));
    expect(reserved).toContain('실행 미확인');
    expect(reserved).toContain('실행한 행동으로 세지 않습니다');
    const sending = await textOf(page.locator('[data-id=try-sending]'));
    expect(sending).toContain('전송 여부 미확인');
    await page.close();
});
it('searches inside autonomy records and keeps keyboard focus on the chosen section', async () => {
    const { page } = await open('search', sampleView, 1280);
    await page.locator('[data-tab=autonomy]').click();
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
