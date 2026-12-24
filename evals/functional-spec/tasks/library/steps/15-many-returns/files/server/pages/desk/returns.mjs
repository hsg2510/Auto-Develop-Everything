import { label } from '../../clock.mjs';
import { button, check, esc, table } from '../../html.mjs';
import { masked } from '../../words.mjs';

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
            `<input type="checkbox" name="loan" value="${loan.id}" form="many" aria-label="${esc(title)} 고르기">`,
            esc(title),
            esc(helping ? masked(name) : name),
            `${label(loan.due)}까지${days > 0 ? ` · 연체 ${days}일` : ''}`,
            helping ? take : take + lose,
        ];
    });
    const many =
        rows.length > 0
            ? `<form method="post" action="/desk/returns" id="many"><label><input type="checkbox" data-all="loan"> 모두 고르기</label> <button>고른 책 돌려받기</button> <span data-chosen="loan"></span></form>`
            : '';
    return `<h1>반납 받기</h1><form>${check('늦은 책만', 'late', onlyLate)} <button>보기</button></form>${many}${table(['고르기', '제목', '회원', '돌려줄 날', '처리'], rows, '나간 책이 없습니다.')}`;
}
