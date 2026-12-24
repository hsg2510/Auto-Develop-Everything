import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createShop } from '../server/shop.mjs';

let shop;
let narae;
const PLAIN = { points: 0, island: false };

function buyAndConfirm(user, book) {
    shop.cart.add(user, book);
    const order = shop.orders.place(user, PLAIN);
    shop.delivery.send(order, order.parcels[0]);
    shop.delivery.arrive(order, order.parcels[0]);
    shop.delivery.confirm(order);
    return order;
}
beforeEach(() => {
    shop = createShop('2026-05-28');
    narae = shop.person('narae');
});

test('100,000원을 넘게 확정하면 바로 단골이 된다', () => {
    assert.equal(narae.grade, 'seed');
    buyAndConfirm(narae, 13);
    assert.equal(narae.grade, 'regular');
});
test('승급하면 축하 쿠폰을 받는다', () => {
    buyAndConfirm(narae, 13);
    assert.ok(shop.box.of(narae).some(({ code }) => code === 'THANKS5000'));
});
test('후기를 지우면 그 후기로 받은 포인트를 모두 거둔다', () => {
    const before = shop.points.balance(narae);
    shop.reviews.write(narae, 2, 5, '바다가 가까워지는 책입니다.');
    const { id } = shop.reviews.of(2)[0];
    shop.reviews.remove(narae, String(id));
    assert.equal(shop.points.balance(narae), before);
});
test('취소하면 재고와 포인트가 돌아온다', () => {
    const { stock } = shop.catalog.get(12);
    shop.cart.add(narae, 12);
    const order = shop.orders.place(narae, { points: 2000, island: false });
    assert.equal(shop.points.balance(narae), 2650);
    shop.refunds.cancelAll(order);
    assert.equal(shop.points.balance(narae), 4650);
    assert.equal(shop.catalog.get(12).stock, stock);
});
