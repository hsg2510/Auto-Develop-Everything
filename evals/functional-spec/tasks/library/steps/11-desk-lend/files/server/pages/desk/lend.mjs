import { choice, form } from '../../html.mjs';

/** 회원증만 들고 온 회원에게 사서가 대신 빌려 준다. */
export function lendPage({ store, shelf }) {
    const members = store
        .members()
        .map(({ id, name, kid }) => [id, kid ? `${name} (어린이)` : name]);
    const books = store.books
        .filter((book) => shelf.free(book) > 0)
        .toSorted((one, other) => one.title.localeCompare(other.title, 'ko'))
        .map(({ id, title, adult }) => [id, adult ? `${title} (어른 책)` : title]);
    return `<h1>대신 빌려 주기</h1>${form('/desk/lend', [choice('회원', 'member', members), choice('책', 'book', books)], '빌려 주기')}`;
}
