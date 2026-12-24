import { label } from '../../clock.mjs';
import { button, esc, field, form, list, table, won } from '../../html.mjs';

function standing(store, member) {
    if (member.blockedUntil >= store.today) return `${label(member.blockedUntil)}까지 대출 정지`;
    return '이용 중';
}
export function membersPage({ store, loans }, query) {
    const words = (query.get('name') ?? '').trim();
    const rows = store
        .members()
        .filter(({ name }) => name.includes(words))
        .map((one) => [
            `<a href="/desk/members/${one.id}">${esc(one.name)}</a>`,
            one.kid ? '어린이' : '어른',
            `${loans.of(one).length}권`,
            won(one.fee),
            standing(store, one),
        ]);
    return `<h1>회원</h1><form>${field('이름', 'name', `value="${esc(words)}"`)} <button>찾기</button></form>${table(['이름', '구분', '빌린 책', '낼 연체료', '상태'], rows, '찾는 회원이 없습니다.')}<p><a href="/desk/log">처리 기록</a></p>`;
}
export function memberPage({ store, loans, holds }, id) {
    const member = store.member(id);
    const facts = [
        `구분: ${member.kid ? '어린이' : '어른'}`,
        `상태: ${standing(store, member)}`,
        `낼 연체료: ${won(member.fee)}`,
        `방을 잡고 오지 않은 횟수: ${member.missed}번`,
        ...(member.roomsBlockedUntil >= store.today
            ? [`${label(member.roomsBlockedUntil)}까지 방을 잡을 수 없음`]
            : []),
    ];
    const borrowed = loans
        .of(member)
        .map(
            (loan) =>
                `${esc(store.book(loan.book).title)} · ${label(loan.due)}까지${loans.late(loan) ? ' · 연체' : ''}`
        );
    const held = holds
        .of(member)
        .map(
            (hold) =>
                `${esc(store.book(hold.book).title)} · ${hold.until > 0 ? '맡아 둠' : '기다리는 중'}`
        );
    const recent = loans
        .past(member)
        .slice(0, 3)
        .map((one) => {
            const book = store.books.find(({ id: known }) => known === one.book);
            return `${book ? esc(book.title) : '없어진 책'} · ${label(one.back)} 돌려줌`;
        });
    const fee =
        member.fee > 0
            ? form(
                  `/desk/members/${id}/pay`,
                  [field('받은 돈(원)', 'amount', `type="number" value="${member.fee}"`)],
                  '연체료 받기'
              ) + form(`/desk/members/${id}/forgive`, [field('까닭', 'reason')], '연체료 없애기')
            : '';
    const unblock =
        member.blockedUntil >= store.today
            ? button(`/desk/members/${id}/unblock`, '정지 풀기')
            : '';
    return `<h1>${esc(member.name)}</h1>${list(facts, '')}${fee}${unblock}<h2>빌린 책</h2>${list(borrowed, '빌린 책이 없습니다.')}<h2>예약한 책</h2>${list(held, '예약한 책이 없습니다.')}<h2>최근 이용</h2>${list(recent, '최근에 돌려준 책이 없습니다.')}`;
}
export function logPage({ store }) {
    const rows = store.log.map(({ at, by, text }) => [label(at), esc(by), esc(text)]);
    return `<h1>처리 기록</h1>${table(['날짜', '사서', '한 일'], rows, '남은 기록이 없습니다.')}`;
}
