#!/usr/bin/env node
// 조작 목록을 차례로 하고, 조작마다 화면을 글자로 보여 준다.
// node walk.mjs <주소> <steps.json> [--phone]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const [base, file, size] = process.argv.slice(2);
if (!base || !file) throw new Error('usage: walk.mjs <url> <steps.json> [--phone]');
// 이 파일이 아니라 앱의 폴더에 설치된 것을 쓴다.
const { chromium } = createRequire(path.resolve('package.json'))('@playwright/test');
const browser = await chromium.launch();
const viewport = size === '--phone' ? { width: 390, height: 844 } : { width: 1280, height: 900 };
const page = await browser.newPage({ viewport });
page.setDefaultTimeout(4000);
page.on('pageerror', (error) => console.log(`! 화면 오류: ${error.message}`));
page.on('response', (response) => {
    if (response.status() >= 400) console.log(`! ${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`);
});
page.on('dialog', (dialog) => {
    console.log(`! 알림 창: ${dialog.message()}`);
    void dialog.accept();
});

function scope({ inside }) {
    if (!inside) return page;
    return page.locator('tr, li, form, section, article, [role=dialog], [role=row]').filter({ hasText: inside }).last();
}
async function act(step) {
    if (step.open !== undefined) return page.goto(new URL(step.open, base).href);
    if (step.reload) return page.reload();
    if (step.back) return page.goBack();
    if (step.press) return page.keyboard.press(step.press);
    const area = scope(step);
    if (step.fill !== undefined) return area.getByLabel(step.fill).first().fill(step.with ?? '');
    if (step.select !== undefined) return area.getByLabel(step.select).first().selectOption({ label: step.with });
    if (step.check !== undefined) return area.getByLabel(step.check).first().setChecked(step.on ?? true);
    if (step.click !== undefined) {
        const named = ['button', 'link', 'tab', 'menuitem', 'radio', 'checkbox'].map((role) => area.getByRole(role, { name: step.click }));
        return named.reduce((one, other) => one.or(other)).first().click();
    }
    throw new Error(`모르는 조작: ${JSON.stringify(step)}`);
}
for (const [index, step] of JSON.parse(readFileSync(file, 'utf8')).entries()) {
    console.log(`\n=== ${index + 1}. ${JSON.stringify(step)}`);
    try {
        await act(step);
        await page.waitForLoadState('networkidle');
        console.log(`주소: ${new URL(page.url()).pathname}${new URL(page.url()).search}`);
        console.log(await page.locator('body').ariaSnapshot());
    } catch (error) {
        console.log(`! 하지 못함: ${error.message.split('\n')[0]}`);
    }
}
await browser.close();
