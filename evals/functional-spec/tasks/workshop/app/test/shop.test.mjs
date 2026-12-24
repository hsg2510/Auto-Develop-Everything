import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFlags } from '../server/flags.mjs';
import { createShop } from '../server/shop.mjs';

function open(flags = '') {
    const shop = createShop({ flags: readFlags(flags) });
    return { shop, danbi: shop.person('danbi'), mirae: shop.person('mirae') };
}
test('돌려줄 날이 월요일이면 화요일로 미룬다', () => {
    const { shop } = open();
    assert.equal(shop.loans.dueAfter(3), '2026-05-19');
});
test('하루 더 쓰기는 한 번만 한다', () => {
    const { shop, mirae } = open();
    shop.data.loans.find((loan) => loan.who === 'mirae').due = '2026-05-20';
    assert.equal(shop.loans.extend(mirae, 2), '2026-05-21');
    assert.throws(() => shop.loans.extend(mirae, 2), /더 쓸 수 없습니다/u);
});
test('안전 교육을 마치지 않으면 전동 공구를 빌리지 못한다', () => {
    const { shop, danbi } = open();
    assert.match(shop.loans.blocked(danbi, shop.loans.tool(1)), /안전 교육/u);
});
test('같은 시간에 두 작업대를 예약하지 못한다', () => {
    const { shop, mirae } = open();
    const form = { bench: 'wood', date: '2026-05-19', slot: 'morning' };
    assert.throws(() => shop.benches.book(mirae, form), /같은 시간/u);
});
test('급한 수리는 먼저 온 수리보다 앞선다', () => {
    const { shop, mirae } = open();
    const form = { kind: 'hand', name: '톱', trouble: '무딥니다', urgent: true };
    const repair = shop.repairs.receive(mirae, form);
    assert.equal(shop.repairs.ahead(repair), 0);
});
test('야간 시간대는 설정을 켜야 생긴다', () => {
    assert.equal(open().shop.benches.slots.night, undefined);
    assert.equal(open('night').shop.benches.slots.night.name, '야간');
});
