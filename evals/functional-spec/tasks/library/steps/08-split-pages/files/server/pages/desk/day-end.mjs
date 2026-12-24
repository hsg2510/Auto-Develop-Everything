import { label } from '../../clock.mjs';
import { button, esc, list, table } from '../../html.mjs';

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
