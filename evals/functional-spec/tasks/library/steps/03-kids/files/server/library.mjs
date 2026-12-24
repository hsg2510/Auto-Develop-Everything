import { EXTRA_DAYS, HOLDS, KID_LOANS, LOANS, PERIOD_DAYS } from './limits.mjs';
import { Refusal } from './web.mjs';

const DAY = 86_400_000;

export class Library {
    constructor(data, now = () => Date.now()) {
        this.data = data;
        this.now = now;
    }
    person(id) {
        return this.data.people.find((one) => one.id === id);
    }
    book(id) {
        const book = this.data.books.find((one) => String(one.id) === String(id));
        if (!book) throw new Refusal('없는 책입니다', 404);
        return book;
    }
    loanOf(book) {
        return this.data.loans.find((one) => one.book === book.id);
    }
    holdsOf(book) {
        return this.data.holds.filter((one) => one.book === book.id);
    }
    loans(user) {
        return this.data.loans.filter(({ member }) => member === user.id);
    }
    holds(user) {
        return this.data.holds.filter(({ member }) => member === user.id);
    }
    late(loan) {
        return loan.due < this.now();
    }
    #lateReader(user) {
        return this.loans(user).some((loan) => this.late(loan));
    }
    search(words, onlyFree) {
        return this.data.books.filter(
            (book) =>
                (book.title.includes(words) || book.author.includes(words)) &&
                (!onlyFree || (!this.loanOf(book) && this.holdsOf(book).length === 0))
        );
    }
    #forAge(user, book) {
        if (book.adult && user.role === 'kid') throw new Refusal('어른 회원만 빌릴 수 있는 책입니다.');
    }
    borrow(user, id) {
        const book = this.book(id);
        this.#forAge(user, book);
        if (this.loanOf(book)) throw new Refusal('다른 사람이 읽고 있습니다.');
        const [first] = this.holdsOf(book);
        if (first && first.member !== user.id) throw new Refusal('예약한 사람이 있습니다.');
        if (this.#lateReader(user)) throw new Refusal('늦은 책을 먼저 돌려주세요.');
        const limit = user.role === 'kid' ? KID_LOANS : LOANS;
        if (this.loans(user).length >= limit) throw new Refusal(`${limit}권까지 빌릴 수 있습니다.`);
        this.data.holds = this.data.holds.filter((one) => one !== first);
        const loan = { id: this.data.next++, book: book.id, member: user.id, extended: 0 };
        this.data.loans.push({ ...loan, due: this.now() + PERIOD_DAYS * DAY });
    }
    extend(user, id) {
        const loan = this.loans(user).find((one) => String(one.id) === id);
        if (!loan) throw new Refusal('빌린 책이 아닙니다.');
        if (loan.extended >= 1) throw new Refusal('한 번만 연장할 수 있습니다.');
        if (this.holdsOf(this.book(loan.book)).length > 0)
            throw new Refusal('예약한 사람이 있어 연장할 수 없습니다.');
        loan.due += EXTRA_DAYS * DAY;
        loan.extended += 1;
    }
    hold(user, id) {
        const book = this.book(id);
        this.#forAge(user, book);
        const loan = this.loanOf(book);
        if (!loan) throw new Refusal('지금 빌릴 수 있는 책입니다.');
        if (loan.member === user.id) throw new Refusal('이미 빌린 책입니다.');
        if (this.holdsOf(book).some(({ member }) => member === user.id))
            throw new Refusal('이미 예약했습니다.');
        if (this.holds(user).length >= HOLDS) throw new Refusal('세 권까지 예약할 수 있습니다.');
        this.data.holds.push({ book: book.id, member: user.id, ready: false });
    }
    release(user, id) {
        const mine = this.holds(user).find(({ book }) => String(book) === id);
        this.data.holds = this.data.holds.filter((one) => one !== mine);
        if (mine?.ready) this.#ready(this.book(id));
    }
    /** 다음에 빌릴 사람에게 알린다. */
    #ready(book) {
        const [first] = this.holdsOf(book);
        if (first) first.ready = true;
    }
    takeBack(id) {
        const loan = this.data.loans.find((one) => String(one.id) === id);
        if (!loan) throw new Refusal('이미 돌려받은 책입니다.');
        this.data.loans = this.data.loans.filter((one) => one !== loan);
        this.#ready(this.book(loan.book));
    }
    wish(user, title, author) {
        if (title.trim() === '' || author.trim() === '')
            throw new Refusal('제목과 지은이를 모두 적으세요.');
        this.data.wishes.push({ id: this.data.next++, member: user.id, title, author });
    }
    accept(id) {
        const wish = this.data.wishes.find((one) => String(one.id) === id);
        if (!wish) throw new Refusal('없는 신청입니다.');
        this.data.wishes = this.data.wishes.filter((one) => one !== wish);
        this.data.books.push({ id: wish.id, title: wish.title, author: wish.author });
    }
}
