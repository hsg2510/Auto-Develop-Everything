import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coupons } from '../server/pricing/coupons.mjs';
import { quote } from '../server/pricing/quote.mjs';

const policy = {
    shippingFee: 3000,
    freeFrom: 30_000,
    islandFee: 3000,
    splitFee: 2500,
    wrapFee: 1500,
    returnFee: 3000,
    grade: 'seed',
};
const delivery = { gift: false, island: false, split: false };
function line(id, price, more = {}) {
    return { id, price, count: 1, category: '인문', fixed: false, preorder: false, ...more };
}

test('쿠폰을 빼고 무료 배송을 판단한다', () => {
    const lines = [line(1, 32_000)];
    assert.equal(quote({ lines, delivery, policy }).shipping, 0);
    const sum = quote({ lines, coupon: coupons.BOOK3000, delivery, policy });
    assert.equal(sum.shipping, 3000);
    assert.equal(sum.total, 32_000);
});
test('묶음 할인을 받은 책은 쿠폰에서 뺀다', () => {
    const series = { series: '골목 탐정' };
    const lines = [line(7, 11_500, series), line(8, 11_500, series), line(9, 12_500, series)];
    const sum = quote({ lines, coupon: coupons.BOOK3000, delivery, policy });
    assert.equal(sum.bundle, 3550);
    assert.equal(sum.off, 0);
});
test('제주·섬 추가 배송비는 무료 배송이어도 받는다', () => {
    const lines = [line(1, 32_000)];
    const sum = quote({ lines, delivery: { ...delivery, island: true }, policy });
    assert.equal(sum.shipping, 3000);
});
