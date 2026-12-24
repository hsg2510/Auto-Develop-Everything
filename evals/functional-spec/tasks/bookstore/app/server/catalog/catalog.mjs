import { Refusal } from '../core/refusal.mjs';

const LOWEST_PRICE = 100;
const MOST_PERCENT = 50;
export const SORTS = {
    new: '새로 나온 순',
    cheap: '값이 낮은 순',
    sold: '많이 팔린 순',
    stars: '별점 높은 순',
};

export class Catalog {
    constructor({ books, calendar, events }) {
        this.books = books;
        this.calendar = calendar;
        this.events = events;
        this.changes = [];
    }
    get(id) {
        const book = this.books.find((one) => String(one.id) === String(id));
        if (!book) throw new Refusal('없는 책입니다', 404);
        return book;
    }
    isPreorder({ published }) {
        return published > this.calendar.today;
    }
    isBuyable({ onSale, stock }) {
        return onSale && stock > 0;
    }
    categories() {
        return [...new Set(this.books.map(({ category }) => category))].toSorted((a, b) =>
            a.localeCompare(b, 'ko')
        );
    }
    search({ words, category, sort }, { sold, average }) {
        const word = words.trim().toLowerCase();
        const orders = {
            new: (a, b) => b.published.localeCompare(a.published),
            cheap: (a, b) => a.price - b.price,
            sold: (a, b) => sold(b.id) - sold(a.id),
            stars: (a, b) => (average(b.id) ?? 0) - (average(a.id) ?? 0),
        };
        return this.books
            .filter(({ onSale }) => onSale)
            .filter((book) => category === '' || book.category === category)
            .filter(({ title, author }) => `${title}\n${author}`.toLowerCase().includes(word))
            .toSorted((a, b) => orders[sort](a, b) || a.title.localeCompare(b.title, 'ko'));
    }

    take(id, count) {
        this.get(id).stock -= count;
    }
    putBack(id, count) {
        this.#setStock(this.get(id), this.get(id).stock + count);
    }
    #setStock(book, stock) {
        const before = book.stock;
        book.stock = stock;
        if (before === 0 && stock > 0) this.events.emit('book.restocked', { book });
    }

    #setPrice(user, book, price) {
        if (price === book.price) return;
        this.changes.unshift({
            book: book.id,
            date: this.calendar.today,
            by: user.name,
            from: book.price,
            to: price,
        });
        book.price = price;
    }
    /** `seenStock`은 화면을 열었을 때의 수량이다. */
    edit(user, id, { price, stock, seenStock, onSale }) {
        const book = this.get(id);
        if (!Number.isInteger(price) || price < LOWEST_PRICE || price % 100 !== 0)
            throw new Refusal('값은 100원부터 100원 단위로 적으세요.');
        if (price < book.price / 2)
            throw new Refusal('지금 값의 절반보다 낮게 한 번에 내릴 수 없습니다.');
        if (!Number.isInteger(stock) || stock < 0) throw new Refusal('수량은 0권부터 적으세요.');
        if (stock !== seenStock && seenStock !== book.stock)
            throw new Refusal(`그사이 수량이 ${book.stock}권으로 바뀌었습니다. 다시 확인하세요.`);
        this.#setPrice(user, book, price);
        book.onSale = onSale;
        if (stock !== seenStock) this.#setStock(book, stock);
    }
    /** 고른 책의 값을 한 번에 바꾼다. 할인 제외 책은 건너뛴다. */
    editPrices(user, ids, percent) {
        if (ids.length === 0) throw new Refusal('값을 바꿀 책을 고르세요.');
        if (!Number.isInteger(percent) || percent === 0 || Math.abs(percent) > MOST_PERCENT)
            throw new Refusal('비율은 -50부터 50까지 0이 아닌 정수로 적으세요.');
        const books = ids.map((id) => this.get(id)).filter(({ fixed }) => !fixed);
        for (const book of books) {
            const price = Math.round((book.price * (100 + percent)) / 10_000) * 100;
            this.#setPrice(user, book, Math.max(LOWEST_PRICE, price));
        }
        return books.length;
    }
    changesOf(id) {
        return this.changes.filter(({ book }) => book === id);
    }
}
