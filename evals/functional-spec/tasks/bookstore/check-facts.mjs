// 정답표의 사실과 불일치를 앱에서 하나씩 확인한다. 순서는 oracle.mjs와 같다.
/* eslint-disable unicorn/no-await-expression-member -- 화면을 열고 한 값만 읽는 일이 거의 전부이다. */
import assert from 'node:assert/strict';

const { equal, match, ok, deepEqual } = assert;
const MIN_POINTS = '포인트는 1,000점부터 100점 단위로 씁니다.';
const FIRST_ONLY = '첫 주문에만 쓸 수 있는 쿠폰입니다.';
const WELCOME = '첫 주문 10% 할인';
const THREE = '3,000원 할인';
const KIDS = '그림책 15% 할인';
const FREE = '기본 배송비 무료';

async function buyAndConfirm(person, keeper, books, choice) {
    const id = await person.order(books, choice);
    await keeper.deliver(id);
    equal((await person.press(`/orders/${id}/confirm`)).notice, '구매를 확정했습니다.');
    return id;
}
const called = async (person, title) =>
    (await person.open('/alerts')).text.split(`기다리시던 ‘${title}’`).length - 1;
const review = (person, book, stars, text) =>
    person.press(`/books/${book}/reviews`, { stars, text });

export const facts = [
    async ({ narae }) => {
        const put = async (id, count) => (await narae.press(`/cart/${id}`, { count })).notice;
        equal(await put(4, 5), '');
        equal(await put(4, 6), '한 책은 다섯 권까지 담을 수 있습니다.');
        equal(await put(5, 2), '‘별자리 도감’은(는) 1권 남았습니다.');
        equal(await put(5, 6), '한 책은 다섯 권까지 담을 수 있습니다.');
    },
    async ({ narae, keeper }) => {
        const id = await narae.order({ 4: 1 });
        ok((await narae.open(`/orders/${id}`)).has('주문 취소하기'));
        await keeper.send(id);
        ok(!(await narae.open(`/orders/${id}`)).has('주문 취소하기'));
        ok((await narae.open(`/orders/${id}/cancel`)).has('취소할 책이 없습니다.'));
        const preorder = await narae.order({ 15: 1 });
        ok((await narae.open(`/orders/${preorder}`)).has('출간 대기'));
        ok((await narae.open(`/orders/${preorder}`)).has('주문 취소하기'));
        const gift = await narae.order({ 4: 1 }, { gift: 'on', to: 'hajun' });
        ok((await narae.open(`/orders/${gift}`)).has('선물 수락 대기'));
        ok((await narae.open(`/orders/${gift}`)).has('주문 취소하기'));
    },
    async ({ hajun, window }) => {
        await hajun.fill({ 1: 1 });
        equal((await hajun.see({ points: '900' })).notice, MIN_POINTS);
        equal((await hajun.see({ points: '1050' })).notice, MIN_POINTS);
        match((await hajun.see({ points: '6100' })).notice, /절반까지/u);
        equal((await hajun.see({ points: '6000' })).amount('낼 돈'), 6000);
        const coupon = await hajun.see({ coupon: KIDS, points: '5200' });
        match(coupon.notice, /15,000원어치/u);
        await hajun.fill({ 1: 2 });
        // 24,000원에서 3,600원을 깎은 20,400원의 절반
        equal((await hajun.see({ coupon: KIDS, points: '9000' })).notice, '');
        const page = await window('도하준');
        await page.goto('/checkout');
        const points = page.getByLabel('쓸 포인트');
        await points.fill('1050');
        await page.getByRole('button', { name: '금액 확인하기' }).click();
        ok(await points.evaluate((input) => !input.validity.valid));
        ok(!page.url().includes('calc'));
    },
    async ({ narae, hajun, keeper }) => {
        await narae.fill({ 14: 1 });
        equal((await narae.see()).amount('배송비'), 3000);
        await narae.fill({ 4: 1 });
        equal((await narae.see()).amount('배송비'), 0);
        await narae.fill({ 14: 0, 4: 0 });
        await buyAndConfirm(narae, keeper, { 13: 1 });
        ok((await narae.open('/')).has('단골'));
        await narae.fill({ 2: 1 });
        equal((await narae.see()).amount('배송비'), 3000);
        await narae.fill({ 2: 0, 12: 1 });
        equal((await narae.see()).amount('배송비'), 0);
        await hajun.fill({ 4: 1 });
        equal((await hajun.see()).amount('배송비'), 0);
    },
    async ({ narae, hajun, keeper }) => {
        for (const [person, want] of [
            [narae, 40],
            [hajun, 220],
        ]) {
            await person.fill({ 4: 1 });
            equal((await person.see()).amount('쌓일 포인트'), want);
        }
        await narae.fill({ 4: 0 });
        await buyAndConfirm(narae, keeper, { 13: 1 });
        await narae.fill({ 4: 1 });
        equal((await narae.see()).amount('쌓일 포인트'), 130);
    },
    async ({ narae }) => {
        const text = '바다가 가까워졌어요.';
        equal(
            (await review(narae, 1, 5, text)).notice,
            '구매를 확정한 책에 한 번만 쓸 수 있습니다.'
        );
        await narae.open('/books/2');
        equal((await review(narae, 2, '', text)).notice, '별점을 고르세요.');
        equal(
            (await review(narae, 2, 5, '아홉글자후기입니다')).notice,
            '후기는 10자 이상 적으세요.'
        );
        equal((await review(narae, 2, 5, text)).notice, '후기를 올렸습니다. 100점을 드렸습니다.');
        match((await review(narae, 2, 5, text)).notice, /한 번만/u);
        match((await review(narae, 14, 4, '가'.repeat(50))).notice, /300점/u);
    },
    async ({ eunbyeol }) => {
        const { raw } = await eunbyeol.open('/');
        const card = (title) => raw.split('<li>').find((one) => one.includes(`>${title}</a>`));
        ok(card('바다를 읽는 법').includes('3권 남음'));
        ok(!card('느린 편지').includes('권 남음'));
        ok(card('다시 찾은 시집').includes('품절'));
        ok(!card('다시 찾은 시집').includes('담기'));
        ok(card('바다를 읽는 법').includes('담기'));
    },
    async ({ eunbyeol }) => {
        await eunbyeol.fill({ 4: 2 });
        match((await eunbyeol.see({ coupon: WELCOME })).notice, /10,000원어치 이상/u);
        await eunbyeol.fill({ 4: 0, 12: 1 });
        equal((await eunbyeol.see({ coupon: WELCOME })).amount('쿠폰 할인'), -2100);
        await eunbyeol.fill({ 12: 0, 5: 1, 14: 1 });
        equal((await eunbyeol.see({ coupon: WELCOME })).amount('쿠폰 할인'), -5000);
    },
    async ({ narae }) => {
        await narae.fill({ 7: 1, 8: 2, 9: 1 });
        equal((await narae.see()).amount('묶음 할인'), -4700);
        await narae.fill({ 9: 0 });
        equal((await narae.see()).amount('묶음 할인'), 0);
        await narae.fill({ 8: 0, 7: 3 });
        equal((await narae.see()).amount('묶음 할인'), 0);
    },
    async ({ narae, keeper }) => {
        const id = await narae.order({ 1: 1 });
        equal(await narae.balance(), 4650);
        await keeper.deliver(id);
        equal(await narae.balance(), 4650);
        await narae.press(`/orders/${id}/confirm`);
        equal(await narae.balance(), 4770);
    },

    async ({ eunbyeol }) => {
        const id = await eunbyeol.order({ 12: 1 }, { coupon: WELCOME });
        await eunbyeol.takeBack(id, 'cancel', { 12: 1 });
        await eunbyeol.fill({ 12: 1 });
        equal((await eunbyeol.see({ coupon: WELCOME })).amount('쿠폰 할인'), -2100);
        await eunbyeol.order({ 12: 1 });
        await eunbyeol.fill({ 12: 1 });
        equal((await eunbyeol.see({ coupon: WELCOME })).notice, FIRST_ONLY);
    },
    async ({ narae }) => {
        await narae.fill({ 7: 1, 8: 1, 9: 1, 1: 1 });
        match((await narae.see({ coupon: THREE })).notice, /20,000원어치 이상/u);
        await narae.fill({ 1: 2 });
        equal((await narae.see({ coupon: THREE })).amount('쿠폰 할인'), -3000);
    },
    async ({ eunbyeol }) => {
        await eunbyeol.fill({ 3: 1, 15: 1 });
        match((await eunbyeol.see({ coupon: WELCOME })).notice, /10,000원어치 이상/u);
        await eunbyeol.fill({ 1: 1 });
        equal((await eunbyeol.see({ coupon: WELCOME })).amount('쿠폰 할인'), -1200);
    },
    async ({ hajun }) => {
        await hajun.fill({ 1: 1, 12: 1 });
        match((await hajun.see({ coupon: KIDS })).notice, /그림책을 15,000원어치/u);
        await hajun.fill({ 4: 1 });
        equal((await hajun.see({ coupon: KIDS })).amount('쿠폰 할인'), -2470);
        await hajun.fill({ 1: 5 });
        equal((await hajun.see({ coupon: KIDS })).amount('쿠폰 할인'), -4000);
    },
    async ({ narae }) => {
        await narae.press('/coupons', { code: 'shipfree' });
        await narae.fill({ 12: 1 });
        const both = await narae.see({ coupon: THREE, shippingCoupon: FREE });
        deepEqual([both.amount('쿠폰 할인'), both.amount('배송비')], [-3000, 0]);
        await narae.fill({ 14: 1 });
        match((await narae.see({ shippingCoupon: FREE })).notice, /이미 무료/u);
    },
    async ({ narae }) => {
        await narae.press('/coupons', { code: 'SHIPFREE' });
        await narae.fill({ 12: 1 });
        const seen = await narae.see({ shippingCoupon: FREE, island: 'on' });
        equal(seen.amount('배송비'), 3000);
    },
    async ({ narae }) => {
        await narae.fill({ 5: 1 });
        equal((await narae.see({ coupon: THREE })).amount('배송비'), 3000);
        equal((await narae.see({ points: '4000' })).amount('배송비'), 0);
    },
    async ({ eunbyeol }) => {
        const refusal = '예약 책은 지난 주문까지 합쳐 한 사람이 두 권까지 살 수 있습니다.';
        equal((await eunbyeol.press('/cart/10', { count: 3 })).notice, refusal);
        const id = await eunbyeol.order({ 10: 2 });
        equal((await eunbyeol.press('/cart/10/add')).notice, refusal);
        await eunbyeol.takeBack(id, 'cancel', { 10: 1 });
        equal((await eunbyeol.press('/cart/10/add')).notice, '장바구니에 담았습니다.');
    },
    async ({ narae }) => {
        await narae.fill({ 1: 1, 10: 1, 15: 1 });
        equal((await narae.see()).amount('배송비'), 0);
        equal((await narae.see({ split: 'on' })).amount('배송비'), 5000);
        equal((await narae.see({ island: 'on' })).amount('배송비'), 3000);
        equal((await narae.see({ split: 'on', island: 'on' })).amount('배송비'), 14_000);
    },
    async ({ eunbyeol, keeper }) => {
        ok((await eunbyeol.open('/books/1')).has('별점 4.5 · 후기 2개'));
        const one = await eunbyeol.open('/books/14');
        ok(one.has('후기 1개') && !one.has('· 후기 1개'));
        await keeper.press('/reviews/1/hide');
        const hidden = await eunbyeol.open('/books/1');
        ok(hidden.has('후기 1개') && !hidden.has('· 후기 1개'));
        ok(!hidden.has('아이와 매일 밤'));
    },
    async ({ narae, keeper }) => {
        const first = await narae.order({ 12: 1 });
        await keeper.deliver(first);
        await keeper.returned(first, narae, { 12: 1 }, 'mind');
        ok((await narae.open(`/orders/${first}`)).has('돌려드린 돈 18,000원'));
        const second = await narae.order({ 12: 1 });
        await keeper.deliver(second);
        await keeper.returned(second, narae, { 12: 1 }, 'damaged');
        ok((await narae.open(`/orders/${second}`)).has('돌려드린 돈 21,000원'));
    },
    async ({ keeper }) => {
        const change = (books, percent) =>
            keeper.press(
                '/desk/books/prices',
                new URLSearchParams([...books.map((id) => ['book', id]), ['percent', percent]])
            );
        match((await change([2], 60)).notice, /-50부터 50까지/u);
        const page = await change([3, 2, 7], 7);
        equal(page.notice, '고른 책 3종 가운데 2종의 값을 바꿨습니다.');
        match(page.line('오늘 나온 소설'), /16,000원/u);
        match(page.line('바다를 읽는 법'), /19,300원/u);
        match(page.line('골목 탐정 1'), /12,300원/u);
    },
    async ({ narae, keeper, window }) => {
        await narae.order({ 4: 1 });
        const sent = await narae.order({ 4: 1 });
        await narae.order({ 15: 1 });
        await keeper.send(sent);
        const page = await window('문보람');
        await page.getByRole('link', { name: '배송 관리' }).click();
        await page.getByLabel('모두 고르기').check();
        await page.getByRole('button', { name: '고른 꾸러미 보내기' }).click();
        const notice = await page.getByRole('status').textContent();
        match(notice, /^고른 꾸러미 4개 가운데 1개를 보냈습니다\.$/u);
    },
    async ({ narae, keeper }) => {
        const fees = { shippingFee: 3000, islandFee: 3000, splitFee: 2500, wrapFee: 1500 };
        const set = (freeFrom) =>
            keeper.press('/desk/settings', { ...fees, returnFee: 3000, freeFrom });
        match((await set(40_050)).notice, /100원 단위/u);
        await set(40_000);
        await buyAndConfirm(narae, keeper, { 13: 1 });
        await narae.fill({ 14: 1 });
        ok((await narae.open('/')).has('단골'));
        equal((await narae.see()).amount('배송비'), 3000);
        await narae.fill({ 4: 1 });
        equal((await narae.see()).amount('배송비'), 0);
    },
    async ({ narae, window }) => {
        await narae.fill({ 1: 1 });
        const gift = { gift: 'on', to: 'eunbyeol', island: 'on' };
        const seen = await narae.see(gift);
        deepEqual([seen.amount('선물 포장'), seen.amount('배송비')], [1500, 3000]);
        const page = await window('이나래');
        await page.goto('/checkout');
        ok(await page.getByLabel('제주·섬 지역으로 보내기').isVisible());
        await page.getByLabel('다른 손님에게 선물하기').check();
        ok(await page.getByLabel('받는 분').isVisible());
        ok(!(await page.getByLabel('제주·섬 지역으로 보내기').isVisible()));
        await narae.fill({ 10: 1 });
        equal((await narae.see(gift)).notice, '예약 책은 선물할 수 없습니다.');
    },

    async ({ narae, keeper }) => {
        await narae.fill({ 1: 1 });
        const seen = await narae.see();
        await keeper.change(1, { price: 13_000 });
        const page = await narae.press('/checkout', { expected: seen.amount('낼 돈') });
        match(page.notice, /^낼 돈이 바뀌었습니다/u);
        equal(page.amount('낼 돈'), 16_000);
        ok((await narae.open('/cart')).has('고양이의 하루'));
    },
    async ({ hajun, keeper }) => {
        await keeper.close(3);
        ok((await hajun.open('/')).has('2026년 5월 31일'));
        ok((await hajun.open('/points')).has('으뜸 · 적립 5%'));
        await keeper.close(1);
        ok((await hajun.open('/points')).has('단골 · 적립 3%'));
        ok((await hajun.open('/points')).has('확정한 금액 42,000원'));
    },
    async ({ narae }) => {
        const id = await narae.order({ 12: 1, 1: 1 }, { coupon: THREE });
        const see = async (book) =>
            (await narae.open(`/orders/${id}/cancel?see=1&count-${book}=1`)).line('돌려받을 돈');
        equal(await see(1), '돌려받을 돈 9,000원');
        equal(await see(12), '돌려받을 돈 15,000원');
        const page = await narae.takeBack(id, 'cancel', { 12: 1 });
        ok(page.has('돌려드린 돈 15,000원'));
        deepEqual([page.amount('배송비'), page.amount('쿠폰 할인')], [3000, 0]);
    },
    async ({ narae, keeper }) => {
        const books = { 12: 1, 1: 1 };
        const first = await narae.order(books, { coupon: THREE });
        await narae.takeBack(first, 'cancel', { 12: 1 });
        match((await narae.open('/coupons')).line(THREE), /쓸 수 있음/u);
        const second = await narae.order(books, { coupon: THREE });
        await keeper.deliver(second);
        await keeper.returned(second, narae, { 12: 1 }, 'mind');
        equal((await narae.open(`/orders/${second}`)).amount('쿠폰 할인'), 0);
        match((await narae.open('/coupons')).line(THREE), /에 씀/u);
    },
    async ({ hajun }) => {
        const books = { 12: 1, 4: 1 };
        const id = await hajun.order(books, { points: '9000' });
        const page = await hajun.takeBack(id, 'cancel', { 12: 1 });
        ok(page.has('돌려드린 돈 16,500원 · 돌려드린 포인트 4,500점'));
    },
    async ({ narae, keeper }) => {
        const id = await narae.order({ 12: 1 }, { points: '2000' });
        await narae.takeBack(id, 'cancel', { 12: 1 });
        const page = await narae.open('/points');
        ok(page.has('1,200점 · 2026년 6월 4일까지'));
        ok(page.has('800점 · 2027년 1월 15일까지'));
        await keeper.close(7);
        equal(await narae.balance(), 4650);
        await keeper.close(1);
        equal(await narae.balance(), 3450);
    },
    async ({ narae, keeper }) => {
        for (const [reason, want] of [
            ['mind', 6],
            ['damaged', 5],
        ]) {
            const id = await narae.order({ 12: 1 });
            await keeper.deliver(id);
            equal(await keeper.stock(12), 5);
            await keeper.returned(id, narae, { 12: 1 }, reason);
            equal(await keeper.stock(12), want);
        }
    },
    async ({ narae, eunbyeol, hajun, keeper }) => {
        await eunbyeol.press('/books/6/wait');
        await hajun.press('/books/6/wait');
        await keeper.change(6, { stock: 1 });
        const poem = '다시 찾은 시집';
        deepEqual([await called(eunbyeol, poem), await called(hajun, poem)], [1, 0]);
        await keeper.change(6, { stock: 0 });
        await keeper.change(6, { stock: 1 });
        deepEqual([await called(eunbyeol, poem), await called(hajun, poem)], [1, 1]);
        const id = await narae.order({ 5: 1 });
        await eunbyeol.press('/books/5/wait');
        await narae.takeBack(id, 'cancel', { 5: 1 });
        equal(await called(eunbyeol, '별자리 도감'), 1);
    },
    async ({ narae, eunbyeol, keeper }) => {
        const id = await narae.order({ 1: 1 }, { gift: 'on', to: 'eunbyeol', message: '축하해' });
        await keeper.close(7);
        ok((await eunbyeol.open('/gifts')).has('6월 4일까지 받을 수 있습니다'));
        await keeper.close(1);
        ok((await eunbyeol.open('/gifts')).has('기간이 지난 선물'));
        const page = await narae.open(`/orders/${id}`);
        ok(page.has('주문 취소') && page.has('돌려드린 돈 16,500원'));
    },
    async ({ narae, eunbyeol, keeper }) => {
        const id = await narae.order({ 1: 1 }, { gift: 'on', to: 'eunbyeol' });
        await eunbyeol.press(`/gifts/${id}/take`, { island: 'on' });
        await keeper.deliver(id);
        await narae.press(`/orders/${id}/confirm`);
        equal(await narae.balance(), 4770);
        equal(await eunbyeol.balance(), 500);
        ok((await eunbyeol.open('/books/1')).has('후기 쓰기'));
        ok(!(await narae.open('/books/1')).has('후기 쓰기'));
        const book = await narae.order({ 11: 1 }, { gift: 'on', to: 'eunbyeol' });
        await eunbyeol.press(`/gifts/${book}/take`);
        await keeper.deliver(book);
        await narae.press(`/orders/${book}/confirm`);
        ok(!(await narae.open('/books/11')).has('후기 쓰기'));
    },
    async ({ narae, keeper }) => {
        const id = await narae.order({ 1: 1 });
        await narae.fill({ 1: 1 });
        await keeper.change(1, { price: 13_000 });
        const page = await narae.open('/cart');
        ok(page.has('담은 뒤 값이 12,000원에서 13,000원으로 바뀌었습니다.'));
        ok(page.has('담은 책값 13,000원'));
        equal((await narae.open(`/orders/${id}`)).amount('책값'), 12_000);
    },
    [
        async ({ hajun, keeper }) => {
            await keeper.close(4);
            match((await hajun.open('/orders')).line('주문 1002'), /배송 완료/u);
            await keeper.close(1);
            match((await hajun.open('/orders')).line('주문 1002'), /구매 확정/u);
        },
        async ({ hajun, keeper }) => {
            await hajun.takeBack('1002', 'return', { 12: 1 }, 'mind');
            await keeper.close(6);
            match((await hajun.open('/orders')).line('주문 1002'), /반품 신청/u);
        },
    ],
    async ({ narae, keeper }) => {
        const id = await narae.order({ 1: 1 });
        await keeper.close(1);
        await narae.takeBack(id, 'cancel', { 1: 1 });
        const page = await keeper.open('/desk/sales');
        match(page.line('2026년 5월 29일 '), /0건 0원 15,000원 -15,000원/u);
        match(page.line('2026년 5월 28일 '), /1건 15,000원 0원/u);
        ok(
            (await keeper.open('/desk/sales.csv?month=2026-05')).raw.includes(
                '2026-05-29,0,0,15000'
            )
        );
    },
    async ({ narae, keeper }) => {
        const books = { 7: 1, 8: 1, 9: 1, 12: 1 };
        const id = await narae.order(books, { coupon: THREE, points: '4000' });
        const line = async (name) => (await keeper.open('/desk/settlement')).line(name);
        match(await line('물결'), /2권 45,000원 35% 15,750원 29,250원/u);
        await keeper.deliver(id);
        match(await line('새벽'), /0권 0원/u);
        await narae.press(`/orders/${id}/confirm`);
        match(await line('물결'), /3권 66,000원/u);
        match(await line('새벽'), /3권 31,950원 40% 12,780원 19,170원/u);
    },
    async ({ narae, eunbyeol }) => {
        await eunbyeol.fill({ 1: 1, 5: 1 });
        await narae.order({ 5: 1 });
        ok((await eunbyeol.open('/cart')).has('품절입니다. 주문에서 빠집니다.'));
        ok(!(await eunbyeol.see()).has('별자리 도감'));
        await eunbyeol.order({});
        const cart = await eunbyeol.open('/cart');
        ok(cart.has('별자리 도감') && !cart.has('고양이의 하루'));
    },
];

/** 의도와 다른 지금 동작을 확인한다. */
export const conflicts = [
    async ({ hajun, keeper }) => {
        const until = '반품 신청은 2026년 6월 1일까지';
        await keeper.close(3);
        const sixth = await hajun.open('/orders/1002');
        ok(sixth.has(until) && sixth.has('반품 신청하기'));
        await keeper.close(1);
        const seventh = await hajun.open('/orders/1002');
        ok(seventh.has('영업일 2026년 6월 1일') && seventh.has(until));
        ok(!seventh.has('반품 신청하기'));
        ok((await hajun.open('/help')).has('7일째 되는 날까지'));
    },
    async ({ narae, keeper }) => {
        await buyAndConfirm(narae, keeper, { 13: 1 });
        ok((await narae.open('/alerts')).has('축하 쿠폰을 30일 안에 쓰세요.'));
        match((await narae.open('/coupons')).line('승급 축하'), /2026년 6월 11일까지/u);
    },
    async ({ narae, eunbyeol }) => {
        await narae.fill({ 1: 1 });
        ok((await narae.see()).has('받는 분에게는 값이 보이지 않습니다.'));
        await narae.order({}, { gift: 'on', to: 'eunbyeol' });
        ok(!(await eunbyeol.open('/gifts')).has('12,000원'));
        ok((await eunbyeol.open('/alerts')).has('‘고양이의 하루’(12,000원)'));
    },
    async ({ narae }) => {
        await review(narae, 2, 5, '바다'.repeat(25));
        equal(await narae.balance(), 4950);
        const page = await narae.open('/books/2');
        ok(page.has('이 후기로 받은 포인트를 모두 거둡니다'));
        await narae.press(/\/reviews\/\d+\/delete/u.exec(page.raw)[0]);
        equal(await narae.balance(), 4850);
    },
    async ({ boram }) => {
        ok(!(await boram.open('/')).has('출판사 정산'));
        equal((await boram.open('/desk/sales')).status, 403);
        const page = await boram.open('/desk/settlement');
        ok(page.status === 200 && page.has('45,000원'));
    },
];
