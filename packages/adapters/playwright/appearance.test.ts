import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readAppearance } from './appearance.js';
import { quit } from './chromium.js';

let browser: Browser;
beforeAll(async () => {
    browser = await chromium.launch();
});
afterAll(() => quit(browser));

it('measures visible styles without keeping a word of the page', async () => {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.setContent(`<html lang="ko"><style>
*{margin:0}body{font:16px/24px Georgia;color:#1f2933;background:#f7f4ee}h1{font-size:28px}
button{font:600 14px Georgia;color:oklch(1 0 0);background:rgb(15,118,110);padding:8px 16px;
border:1px solid #0b5d57;border-radius:6px;transition:background-color .15s,color .2s}
.gone{display:none;font-size:99px}label{font-size:13px;color:rgba(0,0,0,0)}</style>
<h1>비밀 계획</h1><p>안녕하세요 김하늘</p><p>둘째 문단</p><button>저장</button><button>취소</button>
<label>보이지 않는 글자</label><p class="gone">숨김</p></html>`);
    const found = await readAppearance(page);
    expect(found).toMatchObject({
        view: { width: 800, height: 600, scale: 1 },
        language: 'ko',
        spacing: [
            { value: 8, uses: 2 },
            { value: 16, uses: 2 },
        ],
        radii: [{ value: 6, uses: 2 }],
        motions: [
            { value: 'background-color 150ms', uses: 2 },
            { value: 'color 200ms', uses: 2 },
        ],
    });
    const body = { role: 'body', family: 'Georgia', size: 16, weight: 400, lineHeight: 24 };
    expect(found?.typography).toEqual([
        { value: { ...body, color: '#1f2933' }, uses: 2 },
        {
            value: {
                ...body,
                role: 'control',
                size: 14,
                weight: 600,
                lineHeight: null,
                color: '#ffffff',
            },
            uses: 2,
        },
        {
            value: { ...body, role: 'heading', size: 28, weight: 700, color: '#1f2933' },
            uses: 1,
        },
    ]);
    expect(found?.colors).toContainEqual({
        value: { paints: 'background', color: '#0f766e' },
        uses: 2,
    });
    expect(found?.colors).toContainEqual({
        value: { paints: 'border', color: '#0b5d57' },
        uses: 2,
    });
    // The root paints the whole page, although no element shows its colour.
    await page.addStyleTag({ content: 'html{background:#f5f3ec}body{background:none}' });
    const { colors } = (await readAppearance(page))!;
    expect(colors).toContainEqual({ value: { paints: 'background', color: '#f5f3ec' }, uses: 1 });
    expect(JSON.stringify(found)).not.toMatch(/[가-힣]/u);
    await page.close();
});
