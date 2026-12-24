import { addDays, dateLabel } from '../core/calendar.mjs';
import { action, checkbox, dots, esc, field, list, select, table, won } from '../web/html.mjs';
import { sums } from './cart-pages.mjs';
import { PARCEL, statusOf } from './parcels.mjs';
import { REASONS, RETURN_DAYS } from './refund.mjs';

function titlesOf(lines) {
    const more = lines.length > 1 ? ` 외 ${lines.length - 1}종` : '';
    return `${esc(lines[0].title)}${more}`;
}
export function ordersPage(shop, user) {
    const mine = shop.orders.of(user);
    if (mine.length === 0) return '<h1>내 주문</h1><p>주문이 없습니다.</p>';
    const items = mine.map((order) => {
        const status = statusOf(order, shop.orders.left(order));
        const mark = order.gift ? ' · 선물' : '';
        return `<a href="/orders/${order.id}">주문 ${order.id}</a> · ${dateLabel(order.date)} · ${titlesOf(order.lines)}${mark} · ${won(order.sum.total)} · ${status}`;
    });
    return `<h1>내 주문</h1>${list(items)}`;
}

function parcelLine(order, parcel) {
    const books = order.lines.filter(({ id }) => parcel.books.includes(id));
    const names = books.map(({ title }) => esc(title)).join(', ');
    const release =
        parcel.state === 'waiting' ? ` · ${dateLabel(parcel.release)}에 출간하면 보냅니다` : '';
    const until =
        parcel.state === 'arrived' && !order.done && !order.returnRefused
            ? ` · 반품 신청은 ${dateLabel(addDays(parcel.arrivedOn, RETURN_DAYS))}까지`
            : '';
    return `꾸러미 ${parcel.no} · ${names} · ${PARCEL[parcel.state]}${release}${until}`;
}
function refundLine({ date, kind, books, cash, points, fee }) {
    const what = kind === 'cancel' ? '취소' : '반품';
    const cut = fee > 0 ? ` (반품 배송비 ${won(fee)}을 뺐습니다)` : '';
    return `${dateLabel(date)} · ${what} · ${books.map((book) => esc(book)).join(', ')} · 돌려드린 돈 ${won(cash)} · 돌려드린 포인트 ${dots(points)}${cut}`;
}
export function orderPage(shop, user, order) {
    const lines = order.lines.map(({ title, price, count, cancelled, returned }) => {
        const gone = [
            cancelled > 0 ? ` · ${cancelled}권 취소` : '',
            returned > 0 ? ` · ${returned}권 반품` : '',
        ];
        return `${esc(title)} · ${won(price)} · ${count}권${gone.join('')}`;
    });
    const parcels = shop.delivery.parcels(order).map((parcel) => parcelLine(order, parcel));
    const gift = order.gift
        ? `<p>${shop.person(order.gift.to).name} 님께 보내는 선물 · ${esc(order.gift.message)}</p>`
        : '';
    const refused = order.returnRefused
        ? `<p>반품을 받을 수 없습니다: ${esc(order.returnRefused)}</p>`
        : '';
    const isOwner = order.owner === user.id;
    const moves = [
        isOwner && shop.delivery.canConfirm(order)
            ? action(`/orders/${order.id}/confirm`, '구매 확정')
            : '',
        isOwner && shop.refunds.cancellable(order).length > 0
            ? `<p><a href="/orders/${order.id}/cancel">주문 취소하기</a></p>`
            : '',
        isOwner && shop.refunds.returnable(order).length > 0
            ? `<p><a href="/orders/${order.id}/return">반품 신청하기</a></p>`
            : '',
    ];
    return `<h1>주문 ${order.id}</h1><p>${statusOf(order, shop.orders.left(order))}</p>${gift}${list(lines)}${parcels.length > 0 ? `<h2>배송</h2>${list(parcels)}` : ''}${refused}<h2>결제 금액</h2>${sums(order.sum, '낸 돈')}${order.refunds.length > 0 ? `<h2>환불</h2>${list(order.refunds.map((refund) => refundLine(refund)))}` : ''}${moves.join('')}`;
}

/** 취소와 반품은 같은 화면에서 권수를 고르고 돌려받을 금액을 먼저 본다. */
export function takeBackPage(order, { kind, available, typed, reason, plan }) {
    const word = kind === 'cancel' ? '취소' : '반품';
    const counts = available.map(({ id, title, count }) =>
        field(
            `${esc(title)} (${count}권 가운데)`,
            `count-${id}`,
            typed(id) ?? '0',
            `type="number" min="0" max="${count}"`
        )
    );
    const why =
        kind === 'return'
            ? select('까닭', 'reason', [['', '고르세요'], ...Object.entries(REASONS)], reason)
            : '';
    const fee = plan?.fee > 0 ? `<p>반품 배송비 ${won(plan.fee)}을 뺀 금액입니다.</p>` : '';
    const coupon = plan?.losesCoupon ? '<p>쿠폰 할인이 없어집니다.</p>' : '';
    const preview = plan
        ? `<section aria-label="돌려받을 금액"><h2>돌려받을 금액</h2><p>돌려받을 돈 ${won(plan.cash)}</p><p>돌려받을 포인트 ${dots(plan.points)}</p>${fee}${coupon}</section>`
        : '';
    const label = kind === 'cancel' ? '취소하기' : '반품 신청';
    return `<h1>주문 ${order.id} ${word}</h1><form method="get" action="/orders/${order.id}/${kind}">${counts.join('')}${why}<button name="see" value="1">돌려받을 금액 보기</button> <button formmethod="post">${label}</button></form>${preview}<p><a href="/orders/${order.id}">주문으로</a></p>`;
}

const GIFT_STATES = {
    taken: '받은 선물',
    declined: '사양한 선물',
    expired: '기간이 지난 선물',
};
export function giftsPage(shop, user) {
    const gifts = shop.delivery.giftsFor(user);
    if (gifts.length === 0) return '<h1>받은 선물</h1><p>받은 선물이 없습니다.</p>';
    const rows = gifts.map((order) => {
        const { state, message } = order.gift;
        const books = order.lines.map(({ title, count }) => `${esc(title)} ${count}권`).join(', ');
        const parcel = order.parcels[0];
        const isOpen = state === 'offered' && !order.done;
        const status = order.done === 'cancelled' && state === 'offered' ? '취소된 선물' : '';
        const taken = state === 'taken' && !order.done ? ` · ${PARCEL[parcel.state]}` : '';
        const answer = isOpen
            ? `<p>${dateLabel(shop.delivery.giftDeadline(order))}까지 받을 수 있습니다.</p><form method="post" action="/gifts/${order.id}/take">${checkbox('제주·섬 지역으로 받기', 'island', false)}<button>선물 받기</button></form>${action(`/gifts/${order.id}/decline`, '사양하기')}`
            : `<p>${status || GIFT_STATES[state]}${taken}</p>`;
        return `<h2>${shop.person(order.owner).name} 님의 선물</h2><p>${books}</p><p>${esc(message)}</p>${answer}`;
    });
    return `<h1>받은 선물</h1>${list(rows)}`;
}

export function parcelTable(shop, chosen) {
    const heads = ['고르기', '주문', '손님', '책', '보낼 곳', '상태', ''];
    const rows = chosen.map(({ order, parcel }) => {
        const key = `${order.id}-${parcel.no}`;
        const left = shop.orders.left(order).filter(({ id }) => parcel.books.includes(id));
        const books = left.map(({ title, count }) => `${esc(title)} ${count}권`).join(', ');
        const to = order.gift ? order.gift.to : order.owner;
        const isIsland = order.gift ? order.gift.island : order.delivery.island;
        const mark = order.gift ? ' (선물)' : '';
        return [
            `<input type="checkbox" form="send" name="parcel" value="${key}" aria-label="${order.id}의 꾸러미 ${parcel.no} 고르기">`,
            `${order.id}의 꾸러미 ${parcel.no}`,
            `${shop.person(to).name}${mark}`,
            books,
            isIsland ? '제주·섬' : '일반',
            PARCEL[parcel.state],
            parcel.state === 'shipping'
                ? action(`/desk/orders/${order.id}/${parcel.no}/arrive`, '도착 처리')
                : '',
        ];
    });
    return table('꾸러미', heads, rows);
}
