import { button, day } from './pages.mjs';
import { esc } from './web.mjs';

export function deskPage(library) {
    const rows = library.data.loans.map(
        (loan) =>
            `<tr><td>${esc(library.book(loan.book).title)}</td><td>${library.person(loan.member).name}</td><td>${day(loan.due)}까지${library.late(loan) ? ' · 연체' : ''}</td><td>${button(`/loans/${loan.id}/return`, '반납 처리')}</td></tr>`
    );
    return `<h1>반납 받기</h1>${rows.length > 0 ? `<table><tbody>${rows.join('')}</tbody></table>` : '<p>나간 책이 없습니다.</p>'}`;
}
