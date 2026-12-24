import { button, check, choice, esc, field, form, table } from '../../html.mjs';
import { KINDS } from '../../seeds/books.mjs';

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
