import { dateLabel } from '../core/calendar.mjs';
import { parcelTable } from '../orders/pages.mjs';
import { PARCEL } from '../orders/parcels.mjs';
import { REASONS } from '../orders/refund.mjs';
import { checkbox, dots, esc, field, hidden, list, select, table, won } from '../web/html.mjs';

const SELECT_ALL = `<script>
document.querySelector('#all').addEventListener('change', ({ target }) => {
    for (const box of document.querySelectorAll('[name=parcel]')) box.checked = target.checked;
});
</script>`;

/** 먼저 들어온 주문부터 보인다. 취소하거나 확정한 주문의 꾸러미는 빠진다. */
export function parcelsOf(shop, state) {
    return shop.orders.all
        .toReversed()
        .flatMap((order) => shop.delivery.parcels(order).map((parcel) => ({ order, parcel })))
        .filter(({ parcel }) => state === '' || parcel.state === state);
}
export function deskOrdersPage(shop, state) {
    const chosen = parcelsOf(shop, state);
    const filter = select('상태', 'state', [['', '모두'], ...Object.entries(PARCEL)], state);
    const send = `<form id="send" method="post" action="/desk/orders/send"><p><label><input type="checkbox" id="all"> 모두 고르기</label></p><button>고른 꾸러미 보내기</button></form>`;
    return `<h1>배송 관리</h1><form>${filter}<button>보기</button></form>${chosen.length > 0 ? `${send}${parcelTable(shop, chosen)}${SELECT_ALL}` : '<p>꾸러미가 없습니다.</p>'}`;
}

export function returnsPage(shop) {
    const waiting = shop.orders.all.filter(({ request }) => request);
    const items = waiting.map((order) => {
        const { picks, reason, date } = order.request;
        const books = order.lines
            .filter(({ id }) => picks.has(id))
            .map(({ id, title }) => `${esc(title)} ${picks.get(id)}권`);
        const { cash, points } = shop.refunds.estimate(order, picks, { kind: 'return', reason });
        return `<h2>주문 ${order.id}</h2><p>${shop.person(order.owner).name} · ${dateLabel(date)} 신청 · ${REASONS[reason]}</p><p>${books.join(', ')}</p><p>돌려줄 돈 ${won(cash)} · 돌려줄 포인트 ${dots(points)}</p><form method="post" action="/desk/returns/${order.id}/accept"><button>반품 받기</button></form><form method="post" action="/desk/returns/${order.id}/refuse">${field('거절하는 까닭', 'why', '')}<button>거절하기</button></form>`;
    });
    return `<h1>반품 관리</h1>${items.length > 0 ? list(items) : '<p>반품 신청이 없습니다.</p>'}`;
}

export function deskBooksPage(shop) {
    const heads = ['고르기', '책', '값', '수량', '팔린 권수', '상태'];
    const rows = shop.catalog.books.map((book) => [
        `<input type="checkbox" form="prices" name="book" value="${book.id}" aria-label="${esc(book.title)} 고르기">`,
        `<a href="/desk/books/${book.id}">${esc(book.title)}</a>`,
        won(book.price),
        `${book.stock}권`,
        `${shop.orders.soldCount(book.id)}권`,
        [book.onSale ? '판매 중' : '판매 중지', book.fixed ? '할인 제외' : '']
            .filter(Boolean)
            .join(' · '),
    ]);
    return `<h1>책 관리</h1><form id="prices" method="post" action="/desk/books/prices">${field('올리거나 내릴 비율(%)', 'percent', '')}<button>고른 책의 값 바꾸기</button></form>${table('모든 책', heads, rows)}`;
}
export function deskBookPage(shop, book) {
    const changes = shop.catalog
        .changesOf(book.id)
        .map(
            ({ date, by, from, to }) =>
                `${dateLabel(date)} · ${by} · ${won(from)}에서 ${won(to)}으로`
        );
    const waiting = shop.alerts.waiting.filter((one) => one.book === book.id).length;
    return `<h1>${esc(book.title)} 고치기</h1><form method="post" action="/desk/books/${book.id}">${hidden('seenStock', book.stock)}${field('값', 'price', book.price)}${field('수량', 'stock', book.stock)}${checkbox('판매하기', 'onSale', book.onSale)}<button>저장하기</button></form><p>재입고를 기다리는 손님 ${waiting}명</p><h2>값 바꾼 이력</h2>${changes.length > 0 ? list(changes) : '<p>값을 바꾼 적이 없습니다.</p>'}<p><a href="/books/${book.id}">손님 화면으로</a></p>`;
}
