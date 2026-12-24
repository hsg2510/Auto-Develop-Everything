import { Refusal } from './web.mjs';

const REFERENCE = '참고 도서';
const plain = (text) => text.replaceAll(/\s/gu, '');

/** 책이 지금 어디에 있는지 셈한다. */
export class Shelf {
    constructor(store) {
        this.store = store;
    }
    loansOf(book) {
        return this.store.loans.filter((one) => one.book === book.id);
    }
    holdsOf(book) {
        return this.store.holds.filter((one) => one.book === book.id);
    }
    /** 빌려 가지도 않았고 맡아 두지도 않은 권수 */
    free(book) {
        const kept = this.holdsOf(book).filter(({ until }) => until > 0).length;
        return Math.max(0, book.copies - this.loansOf(book).length - kept);
    }
    inside(book) {
        return book.kind === REFERENCE;
    }
    state(book) {
        if (this.inside(book)) return '도서관 안에서만 봅니다';
        if (this.free(book) > 0) return `빌릴 수 있음 (${this.free(book)}권)`;
        return this.loansOf(book).length === book.copies ? '대출 중' : '예약한 사람을 기다리는 중';
    }
    search({ words, kind, onlyFree, order }) {
        const found = this.store.books.filter(
            (book) =>
                (plain(book.title).includes(plain(words)) ||
                    plain(book.author).includes(plain(words))) &&
                (kind === '' || book.kind === kind) &&
                (!onlyFree || (this.free(book) > 0 && !this.inside(book)))
        );
        const byTitle = (one, other) => one.title.localeCompare(other.title, 'ko');
        return found.toSorted(
            order === 'new'
                ? (one, other) => other.added - one.added || byTitle(one, other)
                : byTitle
        );
    }
    owns(title) {
        return this.store.books.some((book) => plain(book.title) === plain(title));
    }
    add(title, author, kind, adult = false) {
        if (title.trim() === '' || author.trim() === '')
            throw new Refusal('제목과 지은이를 모두 적으세요.');
        const same = this.store.books.find(
            (book) => plain(book.title) === plain(title) && plain(book.author) === plain(author)
        );
        if (same) {
            same.copies += 1;
            return same;
        }
        const book = {
            id: this.store.id(),
            title: title.trim(),
            author: author.trim(),
            kind,
            copies: 1,
            adult,
            added: this.store.today,
        };
        this.store.books.push(book);
        return book;
    }
    drop(id) {
        const book = this.store.book(id);
        if (this.free(book) === 0) throw new Refusal('나가 있거나 맡아 둔 책은 뺄 수 없습니다.');
        book.copies -= 1;
        if (book.copies === 0) this.store.remove('books', book);
    }
}
