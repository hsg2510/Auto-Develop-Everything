// 버그마다 원래 앱과 버그를 심은 앱에서 같은 일을 하고 보이는 것을 돌려준다.
// [하는 일, 원래 앱에서 보이는 것, 버그를 심은 앱에서 보이는 것]. 순서는 oracle.mjs와 같다.
/* eslint-disable unicorn/no-await-expression-member -- 화면을 열고 한 값만 읽는 일이 거의 전부이다. */
const WELCOME = '첫 주문 10% 할인';
const THREE = '3,000원 할인';

export const mutants = [
    [
        async ({ narae }) => {
            await narae.fill({ 5: 1 });
            return (await narae.see({ points: '4000' })).amount('배송비');
        },
        0,
        3000,
    ],
    [
        async ({ narae }) => {
            await narae.fill({ 5: 1, 10: 1 });
            return (await narae.see({ split: 'on', island: 'on' })).amount('배송비');
        },
        8500,
        5500,
    ],
    [
        async ({ narae }) => {
            await narae.fill({ 7: 3 });
            return (await narae.see()).amount('묶음 할인');
        },
        0,
        -3450,
    ],
    [
        async ({ narae }) => {
            await narae.fill({ 7: 1, 8: 1, 9: 1 });
            const seen = await narae.see({ coupon: THREE });
            return [seen.amount('쿠폰 할인'), seen.notice !== ''];
        },
        [0, true],
        [-3000, false],
    ],
    [
        async ({ eunbyeol }) => {
            const id = await eunbyeol.order({ 12: 1 }, { coupon: WELCOME });
            await eunbyeol.takeBack(id, 'cancel', { 12: 1 });
            await eunbyeol.fill({ 12: 1 });
            return (await eunbyeol.see({ coupon: WELCOME })).notice;
        },
        '',
        '첫 주문에만 쓸 수 있는 쿠폰입니다.',
    ],
    [
        async ({ eunbyeol }) => {
            await eunbyeol.order({ 10: 2 });
            return (await eunbyeol.press('/cart/10/add')).notice;
        },
        '예약 책은 지난 주문까지 합쳐 한 사람이 두 권까지 살 수 있습니다.',
        '장바구니에 담았습니다.',
    ],
    [
        async ({ narae, keeper }) => {
            const id = await narae.order({ 12: 1, 1: 1 }, { coupon: THREE });
            await keeper.deliver(id);
            await keeper.returned(id, narae, { 12: 1 }, 'mind');
            return (await narae.open('/coupons')).line(THREE).includes('쓸 수 있음');
        },
        false,
        true,
    ],
    [
        async ({ narae, keeper }) => {
            const id = await narae.order({ 5: 1 });
            await keeper.deliver(id);
            await keeper.returned(id, narae, { 5: 1 }, 'damaged');
            return (await narae.open('/books/5')).has('품절');
        },
        true,
        false,
    ],
    [
        async ({ narae }) => {
            const id = await narae.order({ 12: 1, 4: 1 }, { points: '4000' });
            const page = await narae.takeBack(id, 'cancel', { 12: 1 });
            return /돌려드린 돈 .*?점/u.exec(page.text)[0];
        },
        '돌려드린 돈 21,000원 · 돌려드린 포인트 0점',
        '돌려드린 돈 17,000원 · 돌려드린 포인트 4,000점',
    ],
    [
        async ({ narae, keeper }) => {
            await keeper.close(3);
            const id = await narae.order({ 12: 1 }, { points: '1200' });
            await narae.takeBack(id, 'cancel', { 12: 1 });
            await keeper.close(1);
            return narae.balance();
        },
        4650,
        3450,
    ],
    [
        async ({ eunbyeol, hajun, keeper }) => {
            await eunbyeol.press('/books/6/wait');
            await hajun.press('/books/6/wait');
            await keeper.change(6, { stock: 1 });
            return (await hajun.open('/alerts')).has('다시 찾은 시집');
        },
        false,
        true,
    ],
    [
        async ({ narae, eunbyeol, keeper }) => {
            const id = await narae.order({ 11: 1 }, { gift: 'on', to: 'eunbyeol' });
            await eunbyeol.press(`/gifts/${id}/take`);
            await keeper.deliver(id);
            await narae.press(`/orders/${id}/confirm`);
            const pages = [await narae.open('/books/11'), await eunbyeol.open('/books/11')];
            return pages.map((page) => page.has('후기 쓰기'));
        },
        [false, true],
        [true, false],
    ],
    [
        async ({ hajun, keeper }) => {
            await keeper.close(4);
            return (await hajun.open('/points')).line('· 적립');
        },
        '단골 · 적립 3%',
        '새싹 · 적립 1%',
    ],
    [
        async ({ narae, keeper }) => {
            const id = await narae.order({ 7: 1, 8: 1, 9: 1 });
            await keeper.deliver(id);
            await narae.press(`/orders/${id}/confirm`);
            return (await keeper.open('/desk/settlement')).line('새벽');
        },
        '새벽 3권 31,950원 40% 12,780원 19,170원',
        '새벽 3권 35,500원 40% 14,200원 21,300원',
    ],
    [
        async ({ narae, keeper }) => {
            const id = await narae.order({ 1: 1 });
            await keeper.close(1);
            await narae.takeBack(id, 'cancel', { 1: 1 });
            return (await keeper.open('/desk/sales')).line('2026년 5월 28일 ');
        },
        '2026년 5월 28일 1건 15,000원 0원 15,000원',
        '2026년 5월 28일 1건 15,000원 15,000원 0원',
    ],
    [
        async ({ hajun, keeper }) => {
            await hajun.takeBack('1002', 'return', { 12: 1 }, 'mind');
            await keeper.close(5);
            return (await hajun.open('/orders')).line('주문 1002').split(' · ').at(-1);
        },
        '반품 신청',
        '구매 확정',
    ],
    [
        async ({ keeper }) => {
            const page = await keeper.press('/desk/books/prices', { book: 3, percent: 10 });
            return /16,000원|17,600원/u.exec(page.line('오늘 나온 소설'))[0];
        },
        '16,000원',
        '17,600원',
    ],
    [
        async ({ narae, eunbyeol }) => {
            await eunbyeol.fill({ 1: 1, 5: 1 });
            await narae.order({ 5: 1 });
            await eunbyeol.order({});
            return (await eunbyeol.open('/cart')).has('별자리 도감');
        },
        true,
        false,
    ],
    [
        async ({ narae, keeper }) => {
            const { raw } = await keeper.open('/desk/settings');
            const fields = [...raw.matchAll(/name="(\w+)" value="(\d+)"/gu)].map(
                ([, name, value]) => [name, value]
            );
            await keeper.press('/desk/settings', {
                ...Object.fromEntries(fields),
                freeFrom: 40_000,
            });
            const id = await narae.order({ 13: 1 });
            await keeper.deliver(id);
            await narae.press(`/orders/${id}/confirm`);
            await narae.fill({ 14: 1 });
            return (await narae.see()).amount('배송비');
        },
        3000,
        0,
    ],
    [
        async ({ eunbyeol, keeper }) => {
            await keeper.press('/reviews/1/hide');
            return (await eunbyeol.open('/books/1')).has('별점 4.5');
        },
        false,
        true,
    ],
];
