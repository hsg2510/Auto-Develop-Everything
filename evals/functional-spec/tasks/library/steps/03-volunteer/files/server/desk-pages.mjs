import { label } from './clock.mjs';
import { button, check, choice, esc, field, form, list, table, won } from './html.mjs';
import { KINDS } from './seeds/books.mjs';
import { masked } from './words.mjs';

export function returnsPage({ store, loans, fees }, user, query) {
    const helping = user.role === 'volunteer';
    const onlyLate = query.get('late') === 'on';
    const all = store.loans
        .filter((loan) => !onlyLate || loans.late(loan))
        .toSorted((one, other) => one.due - other.due);
    const rows = all.map((loan) => {
        const { title } = store.book(loan.book);
        const days = fees.lateDays(loan);
        const lose = `<form method="post" action="/loans/${loan.id}/lose" data-ask="잃어버린 책으로 처리할까요?"><button>분실 처리</button></form>`;
        const { name } = store.person(loan.member);
        const take = button(`/loans/${loan.id}/return`, '반납 처리');
        return [
            esc(title),
            esc(helping ? masked(name) : name),
            `${label(loan.due)}까지${days > 0 ? ` · 연체 ${days}일` : ''}`,
            helping ? take : take + lose,
        ];
    });
    return `<h1>반납 받기</h1><form>${check('늦은 책만', 'late', onlyLate)} <button>보기</button></form>${table(['제목', '회원', '돌려줄 날', '처리'], rows, '나간 책이 없습니다.')}`;
}
export function pickupPage({ store, holds }) {
    const rows = holds
        .ready()
        .map((hold) => [
            esc(store.book(hold.book).title),
            esc(store.person(hold.member).name),
            `${label(hold.until)}까지`,
            button(`/desk/pickup/${hold.id}/lend`, '빌려 주기') +
                button(`/desk/pickup/${hold.id}/stop`, '맡아 두기 그만'),
        ]);
    return `<h1>찾아갈 책</h1>${table(['제목', '회원', '맡아 두는 날', '처리'], rows, '맡아 둔 책이 없습니다.')}`;
}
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
    return `<h1>${esc(member.name)}</h1>${list(facts, '')}${fee}${unblock}<h2>빌린 책</h2>${list(borrowed, '빌린 책이 없습니다.')}<h2>예약한 책</h2>${list(held, '예약한 책이 없습니다.')}`;
}
export function logPage({ store }) {
    const rows = store.log.map(({ at, by, text }) => [label(at), esc(by), esc(text)]);
    return `<h1>처리 기록</h1>${table(['날짜', '사서', '한 일'], rows, '남은 기록이 없습니다.')}`;
}
export function booksPage({ store, shelf }) {
    const rows = store.books.map((book) => [
        esc(book.title),
        esc(book.author),
        book.kind,
        `${book.copies}권`,
        `${shelf.free(book)}권`,
        button(`/desk/books/${book.id}/drop`, '한 권 빼기'),
    ]);
    const adding = form(
        '/desk/books',
        [
            field('제목', 'title'),
            field('지은이', 'author'),
            choice(
                '갈래',
                'kind',
                KINDS.map((kind) => [kind, kind])
            ),
            check('어른 책', 'adult', false),
        ],
        '들이기'
    );
    return `<h1>책 관리</h1><h2>새 책 들이기</h2>${adding}<h2>가진 책</h2>${table(['제목', '지은이', '갈래', '가진 책', '남은 책', '처리'], rows, '가진 책이 없습니다.')}`;
}
export function reportPage({ report }) {
    const numbers = report.numbers().map(([name, value]) => [name, value]);
    const popular = report.popular().map(({ title, count }) => `${esc(title)} · ${count}번`);
    return `<h1>통계</h1>${table(['항목', '값'], numbers, '')}<h2>이달에 많이 빌려 간 책</h2>${list(popular, '빌려 간 책이 없습니다.')}<p><a href="/desk/report.csv">나간 책 내려받기</a></p>`;
}
export function closePage({ store, closing }) {
    const rows = [
        ['오늘', label(store.today)],
        ['다음 여는 날', label(closing.next())],
        ['오늘 빌려 준 책', `${store.loans.filter(({ from }) => from === store.today).length}권`],
        ['오늘 돌려받은 책', `${store.returned ?? 0}권`],
    ];
    return `<h1>하루 마감</h1>${table(['항목', '값'], rows, '')}<p>마감하면 다음 여는 날로 넘어갑니다. 되돌릴 수 없습니다.</p>${button('/desk/close', '마감하기')}`;
}
