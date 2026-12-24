import { Shop, STATUS } from './shop.mjs';
import { esc, won } from './web.mjs';

export function layout({ body, notice, user }) {
    const customer = user?.role === 'customer';
    const menu = user
        ? `<nav aria-label="주 메뉴"><a href="/">책 고르기</a> ${customer ? '<a href="/cart">장바구니</a> <a href="/orders">내 주문</a>' : '<a href="/orders">모든 주문</a>'}</nav><p>${user.name} 님${customer ? ` · 포인트 ${user.points.toLocaleString('ko')}점` : ''}</p><form method="post" action="/logout"><button>나가기</button></form>`
        : '';
    return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>골목 책방</title><body><header>${menu}</header><main>${notice ? `<p role="status">${esc(notice)}</p>` : ''}${body}</main></body></html>`;
}
export function loginPage(people) {
    return `<h1>골목 책방</h1>${people.map(({ id, name }) => `<form method="post" action="/login"><input type="hidden" name="id" value="${id}"><button>${name}(으)로 들어가기</button></form>`).join('')}`;
}
export function booksPage(shop, user) {
    const card = (book) => {
        const average = shop.average(book.id);
        const state = book.stock === 0 ? '품절' : book.stock <= 3 ? `${book.stock}권 남음` : '';
        const buy =
            user.role === 'customer' && book.stock > 0
                ? `<form method="post" action="/cart/${book.id}/add"><button>담기</button></form>`
                : '';
        return `<li><h2><a href="/books/${book.id}">${book.title}</a></h2><p>${won(book.price)}${book.fixed ? ' · 할인 제외' : ''}</p><p>${state}${average ? ` 별점 ${average}` : ''}</p>${buy}</li>`;
    };
    return `<h1>책 고르기</h1><ul>${shop.data.books.map(card).join('')}</ul>`;
}
export function bookPage(shop, user, book) {
    const reviews = shop.reviews(book.id).map(({ by, stars, text }) => `<li>${shop.person(by).name} · 별점 ${stars} · ${esc(text)}</li>`);
    const write = shop.reviewable(user, book.id)
        ? `<form method="post" action="/books/${book.id}/reviews"><label>별점 <select name="stars"><option value="">고르세요</option>${[5, 4, 3, 2, 1].map((n) => `<option>${n}</option>`).join('')}</select></label><label>후기 <textarea name="text"></textarea></label><button>후기 올리기</button></form>`
        : '';
    const manage =
        user.role === 'clerk'
            ? `<form method="post" action="/books/${book.id}/change"><label>값 <input name="price" value="${book.price}"></label><label>수량 <input name="stock" value="${book.stock}"></label><button>바꾸기</button></form>`
            : '';
    return `<h1>${book.title}</h1><p>${won(book.price)}${book.fixed ? ' · 할인 제외' : ''}</p>${manage}<h2>후기</h2>${reviews.length > 0 ? `<ul>${reviews.join('')}</ul>` : '<p>아직 후기가 없습니다.</p>'}${write}`;
}
function sums({ goods, off, points, shipping, total, earn }) {
    return `<dl><dt>책값</dt><dd>${won(goods)}</dd><dt>쿠폰 할인</dt><dd>-${won(off)}</dd><dt>포인트 사용</dt><dd>-${won(points)}</dd><dt>배송비</dt><dd>${won(shipping)}</dd><dt>낼 돈</dt><dd>${won(total)}</dd><dt>쌓일 포인트</dt><dd>${earn.toLocaleString('ko')}점</dd></dl>`;
}
export function cartPage(shop, user, choice, sum) {
    const lines = shop.lines(user);
    if (lines.length === 0) return '<h1>장바구니</h1><p>담은 책이 없습니다.</p>';
    const rows = lines.map(
        ({ book, count }) =>
            `<tr><td>${book.title}</td><td>${won(book.price)}</td><td><form method="post" action="/cart/${book.id}"><label>${book.title} 수량 <input name="count" size="2" value="${count}"></label><button>수량 바꾸기</button></form></td><td>${won(book.price * count)}</td><td><form method="post" action="/cart/${book.id}"><input type="hidden" name="count" value="0"><button>빼기</button></form></td></tr>`
    );
    const { code, points, island } = choice;
    return `<h1>장바구니</h1><table><tbody>${rows.join('')}</tbody></table>
<form><p><label>쿠폰 번호 <input name="code" value="${esc(code)}"></label></p><p><label>쓸 포인트 <input name="points" value="${points || ''}"></label></p><p><label><input type="checkbox" name="island"${island ? ' checked' : ''}> 제주·섬 지역으로 보내기</label></p><button>계산하기</button></form>
<section aria-label="결제 금액">${sums(sum)}</section>
<form method="post" action="/orders"><input type="hidden" name="code" value="${esc(code)}"><input type="hidden" name="points" value="${points || ''}">${island ? '<input type="hidden" name="island" value="on">' : ''}<button>주문하기</button></form>`;
}
export function ordersPage(shop, user) {
    const all = shop.orders(user);
    const title = user.role === 'clerk' ? '모든 주문' : '내 주문';
    if (all.length === 0) return `<h1>${title}</h1><p>주문이 없습니다.</p>`;
    return `<h1>${title}</h1><ul>${all.map(({ id, status, sum, lines }) => `<li><a href="/orders/${id}">주문 ${id}</a> · ${lines[0].title}${lines.length > 1 ? ` 외 ${lines.length - 1}종` : ''} · ${won(sum.total)} · ${STATUS[status]}</li>`).join('')}</ul>`;
}
export function orderPage(shop, user, order) {
    const moves = Object.entries(Shop.moves)
        .filter(([name]) => shop.can(user, order, name))
        .map(([name, { label }]) => `<form method="post" action="/orders/${order.id}/${name}"><button>${label}</button></form>`);
    const refund = shop.refund(order);
    return `<h1>주문 ${order.id}</h1><p>${STATUS[order.status]}</p><ul>${order.lines.map(({ title, price, count }) => `<li>${title} · ${won(price)} · ${count}권</li>`).join('')}</ul>${sums(order.sum)}${refund === undefined ? '' : `<p>돌려드린 돈 ${won(refund)}</p>`}${moves.join('')}`;
}
