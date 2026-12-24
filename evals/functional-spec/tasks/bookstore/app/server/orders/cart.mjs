import { Refusal } from '../core/refusal.mjs';

const EACH_LIMIT = 5;
const PREORDER_LIMIT = 2;

/** 손님마다 담은 책과 담을 때 본 값을 기억한다. */
export class Cart {
    #carts = new Map();

    constructor({ catalog, ordered }) {
        this.catalog = catalog;
        /** 손님이 그 책을 이미 몇 권 주문했는지 세는 함수 */
        this.ordered = ordered;
    }
    #of(user) {
        if (!this.#carts.has(user.id)) this.#carts.set(user.id, new Map());
        return this.#carts.get(user.id);
    }
    items(user) {
        return [...this.#of(user)].map(([id, { count, price }]) => {
            const book = this.catalog.get(id);
            return { book, count, seenPrice: price, buyable: this.catalog.isBuyable(book) };
        });
    }
    /** 여러 규칙에 걸리면 권수 제한을 남은 수량보다 먼저 알린다. */
    #check(user, book, count) {
        if (!book.onSale) throw new Refusal('판매를 멈춘 책입니다.');
        if (this.catalog.isPreorder(book)) {
            if (count + this.ordered(user, book.id) > PREORDER_LIMIT)
                throw new Refusal(
                    '예약 책은 지난 주문까지 합쳐 한 사람이 두 권까지 살 수 있습니다.'
                );
        } else if (count > EACH_LIMIT) throw new Refusal('한 책은 다섯 권까지 담을 수 있습니다.');
        if (count > book.stock)
            throw new Refusal(`‘${book.title}’은(는) ${book.stock}권 남았습니다.`);
    }
    put(user, id, count) {
        const book = this.catalog.get(id);
        if (!Number.isInteger(count) || count < 0)
            throw new Refusal('수량은 0부터 숫자로 적으세요.');
        if (count === 0) return void this.#of(user).delete(book.id);
        this.#check(user, book, count);
        this.#of(user).set(book.id, { count, price: book.price });
    }
    add(user, id) {
        const book = this.catalog.get(id);
        this.put(user, id, (this.#of(user).get(book.id)?.count ?? 0) + 1);
    }
    /** 살 수 있는 책만 주문 줄로 바꾼다. 품절되거나 판매를 멈춘 책은 장바구니에 남긴다. */
    lines(user) {
        const items = this.items(user).filter(({ buyable }) => buyable);
        for (const { book, count } of items) this.#check(user, book, count);
        return items.map(({ book, count }) => ({
            id: book.id,
            title: book.title,
            publisher: book.publisher,
            category: book.category,
            series: book.series,
            fixed: book.fixed,
            price: book.price,
            preorder: this.catalog.isPreorder(book),
            published: book.published,
            count,
        }));
    }
    removeOrdered(user, lines) {
        for (const { id } of lines) this.#of(user).delete(id);
    }
}
