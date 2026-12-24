import { label } from './clock.mjs';
import { button, check, esc, form, list, table, won } from './html.mjs';
import { HOLDS } from './policy.mjs';

function lateText({ fees }, loan) {
    const days = fees.lateDays(loan);
    if (days === 0) return '';
    const fee = fees.feeOf(loan);
    return ` · 연체 ${days}일${fee > 0 ? ` · ${won(fee)}` : ''}`;
}
export function myPage(library, user) {
    const { store, loans, holds } = library;
    const borrowed = loans
        .of(user)
        .map(
            (loan) =>
                `${esc(store.book(loan.book).title)} · ${label(loan.due)}까지${loan.extended > 0 ? ` · ${loan.extended}번 늘림` : ''}${lateText(library, loan)} ${button(`/loans/${loan.id}/extend`, '기간 늘리기')}`
        );
    const waiting = holds.of(user).map((hold) => {
        const state =
            hold.until > 0
                ? `찾아가세요 (${label(hold.until)}까지)`
                : `${holds.place(hold)}번째로 기다리는 중`;
        return `${esc(store.book(hold.book).title)} · ${state} ${button(`/holds/${hold.id}/cancel`, '예약 취소')}`;
    });
    const warnings = [
        ...(user.blockedUntil >= store.today
            ? [`<p>${label(user.blockedUntil)}까지 빌릴 수 없습니다.</p>`]
            : []),
        ...(user.fee > 0 ? [`<p>낼 연체료: ${won(user.fee)}</p>`] : []),
    ];
    return `<h1>내 서재</h1>${warnings.join('')}<h2>빌린 책</h2>${list(borrowed, '빌린 책이 없습니다.')}<h2>예약한 책 (${waiting.length}/${HOLDS})</h2>${list(waiting, '예약한 책이 없습니다.')}`;
}
export function historyPage({ store, loans }, user) {
    if (!user.keepHistory)
        return '<h1>지난 대출</h1><p>지난 대출을 남기지 않습니다. 내 설정에서 바꿀 수 있습니다.</p>';
    const rows = loans.past(user).map((one) => {
        const book = store.books.find(({ id }) => id === one.book);
        return [
            book ? `<a href="/books/${book.id}">${esc(book.title)}</a>` : '없어진 책',
            label(one.from),
            label(one.back),
        ];
    });
    return `<h1>지난 대출</h1>${table(['제목', '빌린 날', '돌려준 날'], rows, '지난 대출이 없습니다.')}`;
}
export function noticesPage({ notices }, user) {
    const items = notices
        .open(user)
        .map(
            ({ at, text, read }) =>
                `${label(at)} · ${esc(text)}${read ? '' : ' <strong>새 알림</strong>'}`
        );
    return `<h1>알림</h1>${list(items, '알림이 없습니다.')}`;
}
export function settingsPage(user) {
    const fields = [
        check('돌려줄 날 하루 전에 알림 받기', 'remind', user.remind),
        check('지난 대출 남기기', 'history', user.keepHistory),
    ];
    return `<h1>내 설정</h1>${form('/my/settings', fields, '저장하기')}<p>지난 대출을 남기지 않으면 지금까지 남은 기록도 지워집니다.</p>`;
}
