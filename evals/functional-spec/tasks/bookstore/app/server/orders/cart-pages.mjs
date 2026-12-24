import { freeFrom } from '../pricing/shipping.mjs';
import { coupons } from '../pricing/coupons.mjs';
import { action, checkbox, dots, esc, field, hidden, select, table, won } from '../web/html.mjs';

function minus(value) {
    return value > 0 ? `-${won(value)}` : won(0);
}
export function sums(sum, totalLabel) {
    const rows = [
        ['책값', won(sum.goods)],
        ['묶음 할인', minus(sum.bundle)],
        ['쿠폰 할인', minus(sum.off)],
        ['배송비', won(sum.shipping)],
        ['선물 포장', won(sum.wrap)],
        ['포인트 사용', minus(sum.points)],
        [totalLabel, won(sum.total)],
        ['쌓일 포인트', dots(sum.earn)],
    ];
    return `<dl>${rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('')}</dl>`;
}

function stateOf({ book, count, seenPrice, buyable }) {
    if (!book.onSale) return '판매를 멈춘 책입니다. 주문에서 빠집니다.';
    if (!buyable) return '품절입니다. 주문에서 빠집니다.';
    if (count > book.stock) return `${book.stock}권 남았습니다. 수량을 줄이세요.`;
    if (seenPrice !== book.price)
        return `담은 뒤 값이 ${won(seenPrice)}에서 ${won(book.price)}으로 바뀌었습니다.`;
    return '';
}
export function cartPage(shop, user) {
    const items = shop.cart.items(user);
    if (items.length === 0) return '<h1>장바구니</h1><p>담은 책이 없습니다.</p>';
    const rows = items.map((item) => {
        const { book, count } = item;
        const count_ = `<label>${esc(book.title)} 수량 <input name="count" size="2" value="${count}"></label><button>수량 바꾸기</button>`;
        return [
            `<a href="/books/${book.id}">${esc(book.title)}</a>`,
            won(book.price),
            `<form method="post" action="/cart/${book.id}">${count_}</form>`,
            won(book.price * count),
            stateOf(item),
            action(`/cart/${book.id}`, '빼기', hidden('count', 0)),
        ];
    });
    const goods = items
        .filter(({ buyable }) => buyable)
        .reduce((sum, { book, count }) => sum + book.price * count, 0);
    const from = freeFrom({ ...shop.settings.values, grade: user.grade });
    const more =
        goods < from
            ? `<p>${won(from - goods)}어치 더 담으면 기본 배송비가 없습니다.</p>`
            : '<p>기본 배송비가 없습니다.</p>';
    const next = goods > 0 ? `${more}<p><a href="/checkout">주문서 쓰기</a></p>` : '';
    const heads = ['책', '값', '수량', '합계', '안내', ''];
    return `<h1>장바구니</h1>${table('담은 책', heads, rows)}<p>담은 책값 ${won(goods)}</p>${next}`;
}

/** 선물을 고르면 받는 분을 적는 칸을 열고 배송 지역 칸을 닫는다. */
const GIFT_SCRIPT = `<script>
const gift = document.querySelector('[name=gift]');
const show = () => {
    document.querySelector('#gift-fields').hidden = !gift.checked;
    document.querySelector('#place-fields').hidden = gift.checked;
};
gift.addEventListener('change', show);
show();
</script>`;

export function checkoutPage(shop, user, choice, sum) {
    const lines = shop.cart.lines(user);
    const options = (kind) => [
        ['', '쓰지 않음'],
        ...shop.box.choices(user, kind).map(({ id, code }) => [id, coupons[code].label]),
    ];
    const others = shop.people
        .filter(({ role, id }) => role === 'customer' && id !== user.id)
        .map(({ id, name }) => [id, name]);
    const rows = lines.map(({ title, price, count }) => [
        esc(title),
        won(price),
        `${count}권`,
        won(price * count),
    ]);
    const split = shop.orders.canSplit(user)
        ? checkbox('나눠 받기 (먼저 보낼 수 있는 책부터 보냅니다)', 'split', choice.split)
        : '';
    const { gift } = choice;
    return `<h1>주문서</h1>${table('주문할 책', ['책', '값', '수량', '합계'], rows)}
<form method="get" action="/checkout">${hidden('calc', 1)}${hidden('expected', sum.total)}
<fieldset><legend>할인</legend>${select('주문 쿠폰', 'coupon', options('order'), choice.coupon)}${select('배송비 쿠폰', 'shippingCoupon', options('shipping'), choice.shippingCoupon)}${field('쓸 포인트', 'points', choice.points || '', 'type="number" min="1000" step="100"')}</fieldset>
<fieldset><legend>받는 곳</legend>${checkbox('다른 손님에게 선물하기', 'gift', Boolean(gift))}<div id="gift-fields">${select('받는 분', 'to', [['', '고르세요'], ...others], gift?.to)}${field('선물 메시지', 'message', gift?.message ?? '', 'maxlength="50" size="50"')}<p>받는 분에게는 값이 보이지 않습니다.</p></div><div id="place-fields">${checkbox('제주·섬 지역으로 보내기', 'island', choice.island)}</div>${split}</fieldset>
<button>금액 확인하기</button> <button formmethod="post">주문하기</button></form>
<section aria-label="결제 금액"><h2>결제 금액</h2>${sums(sum, '낼 돈')}</section>${GIFT_SCRIPT}`;
}
