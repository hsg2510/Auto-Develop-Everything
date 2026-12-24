import { label } from '../clock.mjs';
import { esc, list } from '../html.mjs';
import { SOON_DAYS } from '../policy.mjs';

function left(days) {
    if (days < 0) return `${-days}일 늦음`;
    return days === 0 ? '오늘까지' : `${days}일 남음`;
}
/** 늦은 책과 며칠 안에 돌려줄 책을 급한 것부터 보여 준다. */
export function dueSoon({ store, loans }, user) {
    if (user.role !== 'member') return '';
    const items = loans
        .of(user)
        .filter(({ due }) => due - store.today <= SOON_DAYS)
        .map(
            ({ book, due }) =>
                `${esc(store.book(book).title)} · ${label(due)} · ${left(due - store.today)}`
        );
    return items.length > 0 ? `<h2>곧 돌려줄 책</h2>${list(items, '')}` : '';
}
