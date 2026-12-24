import { EACH_LIMIT, quote } from './pricing.mjs';
import { Refusal } from './web.mjs';

export const STATUS = {
    paid: '결제 완료',
    shipping: '배송 중',
    arrived: '배송 완료',
    confirmed: '구매 확정',
    cancelled: '주문 취소',
    returning: '반품 신청',
    returned: '반품 완료',
};

export class Shop {
    constructor(data, today = () => new Date().toISOString().slice(0, 10)) {
        this.data = data;
        this.today = today;
    }
    person(id) {
        return this.data.people.find((one) => one.id === id);
    }
    book(id) {
        const book = this.data.books.find((one) => String(one.id) === String(id));
        if (!book) throw new Refusal('없는 책입니다', 404);
        return book;
    }
    #cart(user) {
        return (this.data.carts[user.id] ??= new Map());
    }
    lines(user) {
        return [...this.#cart(user)].map(([id, count]) => ({ book: this.book(id), count }));
    }
    put(user, id, count) {
        const book = this.book(id);
        const cart = this.#cart(user);
        if (count <= 0) return void cart.delete(book.id);
        if (!Number.isInteger(count)) throw new Refusal('수량은 숫자로 적으세요.');
        if (count > EACH_LIMIT) throw new Refusal('한 책은 다섯 권까지 담을 수 있습니다.');
        if (count > book.stock) throw new Refusal(`남은 책이 ${book.stock}권입니다.`);
        cart.set(book.id, count);
    }
    add(user, id) {
        const book = this.book(id);
        this.put(user, id, (this.#cart(user).get(book.id) ?? 0) + 1);
    }
    quote(user, { code, points, island }) {
        const lines = this.lines(user);
        if (lines.length === 0) throw new Refusal('장바구니가 비어 있습니다.');
        return quote({ lines, code, points, island, user, today: this.today() });
    }
    order(user, choice) {
        const sum = this.quote(user, choice);
        const lines = this.lines(user);
        const short = lines.find(({ book, count }) => book.stock < count);
        if (short) throw new Refusal(`‘${short.book.title}’의 남은 수량이 모자랍니다.`);
        for (const { book, count } of lines) book.stock -= count;
        user.points -= sum.points;
        if (choice.code) user.coupons.push(choice.code);
        const order = {
            id: this.data.next++,
            owner: user.id,
            status: 'paid',
            code: choice.code,
            island: choice.island,
            sum,
            lines: lines.map(({ book, count }) => ({
                id: book.id,
                title: book.title,
                price: book.price,
                count,
            })),
        };
        this.data.orders.unshift(order);
        this.#cart(user).clear();
        return order;
    }
    find(user, id) {
        const order = this.data.orders.find((one) => String(one.id) === id);
        if (!order || (user.role !== 'clerk' && order.owner !== user.id))
            throw new Refusal('볼 수 없는 주문입니다', 404);
        return order;
    }
    orders(user) {
        return this.data.orders.filter(({ owner }) => user.role === 'clerk' || owner === user.id);
    }

    #restore(order) {
        for (const { id, count } of order.lines) this.book(id).stock += count;
        this.person(order.owner).points += order.sum.points;
    }
    /** 상태마다 할 수 있는 일. 손님이 하는 일과 책방지기가 하는 일을 나눈다. */
    static moves = {
        cancel: { from: 'paid', to: 'cancelled', role: 'customer', label: '주문 취소' },
        send: { from: 'paid', to: 'shipping', role: 'clerk', label: '보내기' },
        arrive: { from: 'shipping', to: 'arrived', role: 'clerk', label: '도착 처리' },
        confirm: { from: 'arrived', to: 'confirmed', role: 'customer', label: '구매 확정' },
        return: { from: 'arrived', to: 'returning', role: 'customer', label: '반품 신청' },
        accept: { from: 'returning', to: 'returned', role: 'clerk', label: '반품 받기' },
    };
    can(user, order, name) {
        const move = Shop.moves[name];
        return move?.from === order.status && move.role === user.role;
    }
    move(user, order, name) {
        if (!this.can(user, order, name)) throw new Refusal('지금은 할 수 없습니다.');
        order.status = Shop.moves[name].to;
        const owner = this.person(order.owner);
        if (name === 'cancel') {
            this.#restore(order);
            owner.coupons = owner.coupons.filter((code) => code !== order.code);
        }
        // 반품은 쿠폰을 돌려주지 않는다.
        if (name === 'accept') this.#restore(order);
        if (name === 'confirm') owner.points += order.sum.earn;
    }
    refund({ status, sum }) {
        if (status === 'cancelled') return sum.total;
        if (status === 'returned') return sum.total - sum.shipping;
        return undefined;
    }

    reviews(id) {
        return this.data.reviews.filter((one) => one.book === id);
    }
    reviewable(user, id) {
        const bought = this.data.orders.some(
            ({ owner, status, lines }) =>
                owner === user.id && status === 'confirmed' && lines.some((line) => line.id === id)
        );
        return bought && !this.reviews(id).some(({ by }) => by === user.id);
    }
    review(user, id, stars, text) {
        const book = this.book(id);
        if (!this.reviewable(user, book.id)) throw new Refusal('구매를 확정한 책에 한 번만 쓸 수 있습니다.');
        if (![1, 2, 3, 4, 5].includes(stars)) throw new Refusal('별점을 고르세요.');
        if (text.trim().length < 10) throw new Refusal('후기는 10자 이상 적으세요.');
        this.data.reviews.push({ book: book.id, by: user.id, stars, text: text.trim() });
    }
    average(id) {
        const all = this.reviews(id);
        if (all.length === 0) return undefined;
        return (all.reduce((sum, { stars }) => sum + stars, 0) / all.length).toFixed(1);
    }
    change(user, id, { price, stock }) {
        if (user.role !== 'clerk') throw new Refusal('책방지기만 바꿀 수 있습니다.', 403);
        if (!Number.isInteger(price) || price < 100) throw new Refusal('값은 100원부터 적으세요.');
        if (!Number.isInteger(stock) || stock < 0) throw new Refusal('수량은 0권부터 적으세요.');
        Object.assign(this.book(id), { price, stock });
    }
}
