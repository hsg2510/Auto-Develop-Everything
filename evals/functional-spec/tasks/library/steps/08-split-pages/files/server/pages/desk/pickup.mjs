import { label } from '../../clock.mjs';
import { button, esc, table } from '../../html.mjs';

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
