// 확인에서 함께 쓰는 조작.
import assert from 'node:assert/strict';

export const DANBI = /^김단비/u;
export const JIHUN = /^오지훈/u;
export const MIRAE = /^정미래/u;
export const SERA = /^박세라/u;
export const GITAE = /^한기태/u;

export const press = (scope, name) => scope.getByRole('button', { name, exact: true }).click();
export const has = (scope, name) => scope.getByRole('button', { name, exact: true }).isVisible();
export const text = (page) => page.locator('main').innerText();
export const row = (page, ...parts) =>
    parts.reduce((found, part) => found.filter({ hasText: part }), page.locator('tbody tr'));
export const path = (page) => new URL(page.url()).pathname + new URL(page.url()).search;

export async function includes(page, ...parts) {
    const shown = await text(page);
    for (const part of parts) assert.ok(shown.includes(part), `‘${part}’이 없다:\n${shown}`);
}
export async function excludes(page, ...parts) {
    const shown = await text(page);
    for (const part of parts) assert.ok(!shown.includes(part), `‘${part}’이 있다:\n${shown}`);
}
/** 화면이 바뀔 때까지 기다리며 확인한다. */
export async function soon(read, expected) {
    let last;
    for (let turn = 0; turn < 60; turn += 1) {
        last = await read();
        if (last === expected) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(last, expected);
}
export const state = async (page) => page.locator('dt:text-is("상태") + dd').innerText();
export async function borrow(page, id, days = 1) {
    await page.goto(`/tools/${id}`);
    await page.getByLabel(`${days}일`, { exact: true }).check();
    await page.getByLabel('보증 안내를 읽었습니다').check();
    await press(page, '빌리기');
    await includes(page, '빌렸습니다.');
}
export async function giveBack(page, name) {
    await page.goto('/my');
    await press(row(page, name), '반납 신청');
}
export async function receive(page, name, damaged = false) {
    await page.goto('/staff/counter');
    await page.getByLabel(name, { exact: true }).check();
    if (damaged) await page.getByLabel(`${name} 상함`).check();
    await press(page, '고른 1건 받기');
    await includes(page, '1건 받았습니다.');
}
export async function seats(page, date, bench, slot) {
    await page.goto(`/benches?date=2026-05-${date}&bench=${bench}&slot=${slot}`);
    return page.locator('#seats').innerText();
}
export async function book(page, date, bench, slot) {
    await seats(page, date, bench, slot);
    await press(page, '예약');
    await soon(async () => (await page.locator('#answer').innerText()) !== '', true);
    return page.locator('#answer').innerText();
}
export async function fillBoard(page, { wood = '소나무', width = 10, thickness = 12, count = 1 }) {
    await page.getByRole('combobox', { name: '나무', exact: true }).selectOption(wood);
    await page.getByLabel('너비(cm)').fill(String(width));
    await page.getByLabel('두께').selectOption(`${thickness}mm`);
    await page.getByLabel('장수').fill(String(count));
    return page.locator('#board-price').innerText();
}
export async function order(page, board, edge = false) {
    await page.goto('/quote');
    await fillBoard(page, board);
    if (edge) await page.getByLabel('모서리 가공').check();
    await press(page, '재료 신청');
    await soon(
        async () => (await page.locator('#answer').innerText()).includes('신청했습니다'),
        true
    );
}
export async function stockCount(page, name) {
    await page.goto('/staff/stock');
    return Number(await row(page, name).locator('output').innerText());
}
export async function join(page, id) {
    await page.goto(`/classes/${id}`);
    await press(page, '신청하기');
    await soon(async () => (await page.locator('#answer').innerText()) !== '', true);
    return page.locator('#answer').innerText();
}
export async function startRepair(page, name, kind) {
    await page.goto('/repairs/new');
    await page.getByLabel('물건 이름').fill(name);
    await page.getByLabel(kind, { exact: true }).check();
    await press(page, '다음');
}
export async function handRepair(page, name, urgent = false) {
    await startRepair(page, name, '손 공구');
    await press(page, '다음');
    await page.getByLabel('고장 난 곳').fill('날이 무딥니다');
    if (urgent) await page.getByLabel('급합니다').check();
    await press(page, '접수하기');
    await page.waitForURL('**/repairs');
}
export async function desk(page, name, action, amount) {
    await page.goto('/staff/repairs');
    if (amount) await row(page, name).getByLabel('부품값').fill(String(amount));
    await press(row(page, name), action);
}
export async function notice(page, title, fixed = false) {
    await page.goto('/staff/notices');
    await page.getByLabel('제목').fill(title);
    if (fixed) await page.getByLabel('닫지 못하게 하기').check();
    await press(page, '올리기');
}
export async function closeDay(page, day) {
    await page.goto('/staff/days');
    await page.getByLabel('날짜').fill(day);
    await press(page, '쉬는 날로 두기');
}
