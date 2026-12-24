import { dateLabel } from '../core/calendar.mjs';
import { action, dots, esc, list, select, won } from '../web/html.mjs';
import { SORTS } from './catalog.mjs';

const FEW = 3;

function stockLabel(shop, book) {
    if (!book.onSale) return '판매 중지';
    if (book.stock === 0) return '품절';
    if (shop.catalog.isPreorder(book)) return `예약 판매 · ${dateLabel(book.published)} 출간`;
    return book.stock <= FEW ? `${book.stock}권 남음` : '';
}
function tags(shop, book) {
    const parts = [
        won(book.price),
        book.fixed ? '할인 제외' : '',
        book.series ? `${book.series} 시리즈` : '',
        stockLabel(shop, book),
    ];
    return parts.filter(Boolean).join(' · ');
}
function starLine(shop, id) {
    const average = shop.reviews.average(id);
    const count = shop.reviews.visible(id).length;
    if (average !== undefined) return `별점 ${average.toFixed(1)} · 후기 ${count}개`;
    return count > 0 ? `후기 ${count}개` : '';
}
function addButton(shop, user, book) {
    if (user.role !== 'customer' || !shop.catalog.isBuyable(book)) return '';
    return action(`/cart/${book.id}/add`, shop.catalog.isPreorder(book) ? '예약 담기' : '담기');
}

export function booksPage(shop, user, search) {
    const found = shop.catalog.search(search, {
        sold: (id) => shop.orders.soldCount(id),
        average: (id) => shop.reviews.average(id),
    });
    const items = found.map(
        (book) =>
            `<h2><a href="/books/${book.id}">${esc(book.title)}</a></h2><p>${esc(book.author)} · ${book.category}</p><p>${tags(shop, book)}</p><p>${starLine(shop, book.id)}</p>${addButton(shop, user, book)}`
    );
    const categories = [
        ['', '모든 분야'],
        ...shop.catalog.categories().map((category) => [category, category]),
    ];
    return `<h1>책 고르기</h1><form role="search"><p><label>제목이나 지은이 <input name="words" value="${esc(search.words)}"></label></p>${select('분야', 'category', categories, search.category)}${select('정렬', 'sort', Object.entries(SORTS), search.sort)}<button>찾기</button></form>${items.length > 0 ? list(items) : '<p>찾는 책이 없습니다.</p>'}`;
}

function reviewFields({ stars = '', text = '' } = {}) {
    const options = [['', '고르세요'], ...[5, 4, 3, 2, 1].map((n) => [n, String(n)])];
    return `${select('별점', 'stars', options, stars)}<p><label>후기 <textarea name="text" rows="4" cols="40">${esc(text)}</textarea></label></p>`;
}
function reviewItem(shop, user, review) {
    const { id, by, stars, text, edited, hidden } = review;
    const isMine = by === user.id;
    if (hidden && !isMine && user.role !== 'keeper') return '';
    const state = `${edited ? ' · 고침' : ''}${hidden ? ' · 책방지기가 숨긴 후기입니다' : ''}`;
    const mine = isMine
        ? `<details><summary>후기 고치기</summary><form method="post" action="/reviews/${id}/edit">${reviewFields(review)}<button>고친 후기 저장</button></form></details>${action(`/reviews/${id}/delete`, '후기 지우기')}<p>지우면 이 후기로 받은 포인트를 모두 거둡니다. 같은 책에 다시 쓸 수 없습니다.</p>`
        : '';
    const manage =
        user.role === 'keeper'
            ? action(`/reviews/${id}/hide`, hidden ? '후기 보이기' : '후기 숨기기')
            : '';
    return `<li><p>${shop.person(by).name} · 별점 ${stars}${state}</p><p>${esc(text)}</p>${mine}${manage}</li>`;
}

export function bookPage(shop, user, book) {
    const reviews = shop.reviews.of(book.id).map((one) => reviewItem(shop, user, one));
    const canWrite = user.role === 'customer' && shop.reviews.canWrite(user, book.id);
    const write = canWrite
        ? `<h3>후기 쓰기</h3><form method="post" action="/books/${book.id}/reviews">${reviewFields()}<button>후기 올리기</button></form><p>후기를 쓰면 ${dots(100)}, 50자 이상 쓰면 ${dots(300)}을 드립니다.</p>`
        : '';
    const isGone = book.onSale && book.stock === 0;
    const waiting = shop.alerts.isWaiting(user, book.id);
    const wait =
        user.role === 'customer' && isGone
            ? action(`/books/${book.id}/wait`, waiting ? '알림 신청 취소' : '재입고 알림 받기')
            : '';
    const manage =
        user.role === 'keeper' ? `<p><a href="/desk/books/${book.id}">책 고치기</a></p>` : '';
    return `<h1>${esc(book.title)}</h1><p>${esc(book.author)} · ${esc(book.publisher)} · ${book.category}</p><p>${tags(shop, book)}</p>${addButton(shop, user, book)}${wait}${manage}<h2>후기</h2><p>${starLine(shop, book.id)}</p>${reviews.join('') === '' ? '<p>아직 후기가 없습니다.</p>' : `<ul>${reviews.join('')}</ul>`}${write}`;
}
