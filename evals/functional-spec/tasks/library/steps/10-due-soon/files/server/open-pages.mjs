import { label } from './clock.mjs';
import { button, check, choice, esc, field, form, list, table } from './html.mjs';
import { closedName } from './open-days.mjs';
import { dueSoon } from './pages/due-soon.mjs';
import { FEE_PER_DAY, KEEP_DAYS, LOAN_DAYS, LOANS } from './policy.mjs';
import { LONGEST } from './reviews.mjs';
import { KINDS } from './seeds/books.mjs';

const GROUPS = [
    ['회원', ({ role, kid }) => role === 'member' && !kid],
    ['어린이 회원', ({ kid }) => kid],
    ['봉사자', ({ role }) => role === 'volunteer'],
    ['사서', ({ role }) => role === 'librarian'],
];
export function loginPage({ store }) {
    const groups = GROUPS.map(([name, belongs]) => {
        const buttons = store.people
            .filter(belongs)
            .map((one) => button('/login', esc(one.name), { id: one.id }));
        return `<h2>${name}</h2>${buttons.join('')}`;
    });
    return `<h1>마을 도서관</h1><p>이름을 누르면 들어갑니다.</p>${groups.join('')}`;
}
export function aboutPage() {
    const rules = [
        `매주 ${closedName}은 쉽니다.`,
        `책은 ${LOAN_DAYS}일 동안 빌립니다. 돌려줄 날이 쉬는 날이면 다음 여는 날까지입니다.`,
        `어른 회원은 ${LOANS.adult}권, 어린이 회원은 ${LOANS.kid}권까지 빌립니다.`,
        `늦으면 하루 ${FEE_PER_DAY}원씩 연체료가 붙습니다. 어린이 회원은 연체료 대신 늦은 날만큼 빌릴 수 없습니다.`,
        `예약한 책은 여는 날로 ${KEEP_DAYS}일 동안 맡아 둡니다.`,
        '참고 도서는 도서관 안에서만 봅니다.',
    ];
    return `<h1>이용 안내</h1>${list(rules, '')}`;
}
function actions({ shelf, holds }, user, book) {
    if (user.role !== 'member' || shelf.inside(book)) return '';
    if (shelf.free(book) > 0 || holds.kept(user, book))
        return button(`/books/${book.id}/borrow`, '빌리기');
    return button(`/books/${book.id}/hold`, '예약하기');
}
const nameOf = (book) => `${esc(book.title)}${book.adult ? ' (어른 책)' : ''}`;

export function searchPage(library, user, query) {
    const asked = {
        words: query.get('words') ?? '',
        kind: query.get('kind') ?? '',
        onlyFree: query.get('free') === 'on',
        order: query.get('order') ?? 'title',
    };
    const rows = library.shelf
        .search(asked)
        .map((book) => [
            `<a href="/books/${book.id}">${nameOf(book)}</a>`,
            esc(book.author),
            book.kind,
            library.shelf.state(book),
            actions(library, user, book),
        ]);
    const fields = [
        field('제목이나 지은이', 'words', `value="${esc(asked.words)}"`),
        choice('갈래', 'kind', [['', '모두'], ...KINDS.map((one) => [one, one])], asked.kind),
        choice(
            '차례',
            'order',
            [
                ['title', '제목순'],
                ['new', '새로 들어온 순'],
            ],
            asked.order
        ),
        check('빌릴 수 있는 책만', 'free', asked.onlyFree),
    ];
    const soon = query.size === 0 ? dueSoon(library, user) : '';
    return `<h1>책 찾기</h1>${soon}<form>${fields.join(' ')} <button>찾기</button></form>${table(['제목', '지은이', '갈래', '상태', '하기'], rows, '찾는 책이 없습니다.')}`;
}
function reviewLine({ store }, user, review) {
    const writer = esc(store.person(review.member).name);
    if (user.role === 'librarian')
        return `${writer}: ${esc(review.text)}${review.hidden ? ' (가림)' : ''} ${button(`/reviews/${review.id}/toggle`, review.hidden ? '다시 보이기' : '가리기')}`;
    return `${writer}: ${esc(review.text)}${review.hidden ? ' (사서가 가린 글입니다)' : ''}`;
}
export function bookPage(library, user, id) {
    const book = library.store.book(id);
    const line = library.shelf.holdsOf(book).length;
    const seen = library.reviews
        .of(book)
        .filter(({ hidden, member }) => !hidden || user.role === 'librarian' || member === user.id);
    const writing =
        user.role === 'member' && library.reviews.may(user, book)
            ? form(
                  `/books/${book.id}/review`,
                  [
                      field('한 줄 평', 'text', `maxlength="${LONGEST}" data-count="written"`),
                      '<span id="written"></span>',
                  ],
                  '남기기'
              )
            : '';
    const back = library.shelf
        .loansOf(book)
        .map(({ due }) => due)
        .toSorted((one, other) => one - other)[0];
    const facts = [
        `지은이: ${esc(book.author)}`,
        `갈래: ${book.kind}`,
        `가진 책: ${book.copies}권`,
        `상태: ${library.shelf.state(book)}`,
        `예약: ${line}명`,
        ...(library.shelf.state(book) === '대출 중'
            ? [`가장 빠른 반납 예정일: ${label(back)}`]
            : []),
    ];
    return `<h1>${nameOf(book)}</h1>${list(facts, '')}${actions(library, user, book)}<h2>한 줄 평</h2>${list(
        seen.map((one) => reviewLine(library, user, one)),
        '아직 글이 없습니다.'
    )}${writing}`;
}
