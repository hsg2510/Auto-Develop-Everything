import { Refusal } from './web.mjs';

export const LONGEST = 50;

/** 한 줄 평 */
export class Reviews {
    constructor(store) {
        this.store = store;
    }
    of(book) {
        return this.store.reviews.filter((one) => one.book === book.id);
    }
    may(user, book) {
        const mine = (one) => one.member === user.id && one.book === book.id;
        return this.store.loans.some(mine) || this.store.past.some(mine);
    }
    /** 이미 쓴 글이 있으면 새 글로 바꾼다. */
    write(user, id, text) {
        const book = this.store.book(id);
        if (!this.may(user, book)) throw new Refusal('빌린 적이 있는 책에만 쓸 수 있습니다.');
        const words = text.trim();
        if (words === '') throw new Refusal('한 줄 평을 적으세요.');
        if (words.length > LONGEST) throw new Refusal(`${LONGEST}자까지 쓸 수 있습니다.`);
        const old = this.of(book).find(({ member }) => member === user.id);
        if (old?.hidden) throw new Refusal('사서가 가린 글은 고칠 수 없습니다.');
        if (old) old.text = words;
        else
            this.store.reviews.push({
                id: this.store.id(),
                book: book.id,
                member: user.id,
                text: words,
                hidden: false,
            });
    }
    toggle(id) {
        const review = this.store.reviews.find((one) => String(one.id) === id);
        if (!review) throw new Refusal('없는 글입니다.');
        review.hidden = !review.hidden;
        return review.hidden;
    }
}
