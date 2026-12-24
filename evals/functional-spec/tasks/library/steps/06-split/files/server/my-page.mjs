import { button, day } from './pages.mjs';
import { esc } from './web.mjs';

export function myPage(library, user) {
    const loans = library.loans(user).map((loan) => {
        const { title } = library.book(loan.book);
        return `<li>${esc(title)} · ${day(loan.due)}까지${library.late(loan) ? ' · 연체' : ''}${button(`/loans/${loan.id}/extend`, '기간 늘리기')}</li>`;
    });
    const holds = library.holds(user).map(({ book, ready }) => {
        const { title } = library.book(book);
        return `<li>${esc(title)} · ${ready ? '찾아가세요' : '기다리는 중'}${button(`/books/${book}/release`, '예약 취소')}</li>`;
    });
    return `<h1>내 서재</h1><h2>빌린 책</h2>${loans.length > 0 ? `<ul>${loans.join('')}</ul>` : '<p>빌린 책이 없습니다.</p>'}<h2>예약한 책</h2>${holds.length > 0 ? `<ul>${holds.join('')}</ul>` : '<p>예약한 책이 없습니다.</p>'}`;
}
