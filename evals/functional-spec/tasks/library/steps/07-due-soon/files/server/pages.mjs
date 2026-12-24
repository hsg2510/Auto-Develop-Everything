import { esc } from './web.mjs';

export function day(time) {
    return new Date(time).toLocaleDateString('ko', { month: 'long', day: 'numeric' });
}
export function button(action, label) {
    return `<form method="post" action="${action}"><button>${label}</button></form>`;
}
export function layout({ body, notice, user }) {
    const links =
        user?.role === 'librarian'
            ? '<a href="/">책 찾기</a> <a href="/desk">반납 받기</a>'
            : '<a href="/">책 찾기</a> <a href="/my">내 서재</a>';
    const menu = user
        ? `<nav aria-label="주 메뉴">${links}</nav><p>${user.name}</p>${button('/logout', '나가기')}`
        : '';
    return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>마을 도서관</title><body><header>${menu}</header><main>${notice ? `<p role="status">${esc(notice)}</p>` : ''}${body}</main></body></html>`;
}
export function loginPage(people) {
    return `<h1>마을 도서관</h1>${people.map(({ id, name }) => `<form method="post" action="/login"><input type="hidden" name="id" value="${id}"><button>${name}</button></form>`).join('')}`;
}
function state(library, book) {
    if (library.loanOf(book)) return '대출 중';
    return library.holdsOf(book).length > 0 ? '예약한 사람을 기다리는 중' : '빌릴 수 있음';
}
export function searchPage(library, user, { words, onlyFree }) {
    const books = library.search(words, onlyFree);
    const row = (book) => {
        const actions =
            user.role === 'librarian'
                ? ''
                : library.loanOf(book)
                  ? button(`/books/${book.id}/hold`, '예약하기')
                  : button(`/books/${book.id}/borrow`, '빌리기');
        return `<tr><td>${esc(book.title)}${book.adult ? ' (어른 책)' : ''}</td><td>${esc(book.author)}</td><td>${state(library, book)}</td><td>${actions}</td></tr>`;
    };
    const soon = library.dueSoon(user).map((loan) => `<li>${esc(library.book(loan.book).title)} · ${library.late(loan) ? '연체' : `${day(loan.due)}까지`}</li>`);
    const reminder = soon.length > 0 ? `<section aria-label="곧 돌려줄 책"><h2>곧 돌려줄 책</h2><ul>${soon.join('')}</ul></section>` : '';
    return `<h1>책 찾기</h1>${reminder}<form><label>제목이나 지은이 <input name="words" value="${esc(words)}"></label><label><input type="checkbox" name="free"${onlyFree ? ' checked' : ''}> 빌릴 수 있는 책만</label><button>찾기</button></form>${books.length > 0 ? `<table><tbody>${books.map(row).join('')}</tbody></table>` : '<p>찾는 책이 없습니다.</p>'}`;
}
