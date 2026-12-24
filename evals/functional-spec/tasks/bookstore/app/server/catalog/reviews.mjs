import { addDays } from '../core/calendar.mjs';
import { Refusal } from '../core/refusal.mjs';

const SHORTEST = 10;
const LONG = 50;
const REWARD = { short: 100, long: 300 };
const REWARD_DAYS = 90;
const AVERAGE_FROM = 2;

export class Reviews {
    constructor({ calendar, orders, points }) {
        this.calendar = calendar;
        this.orders = orders;
        this.points = points;
        this.all = [];
        this.next = 1;
    }
    import(review) {
        this.all.push({ id: this.next++, date: this.calendar.today, ...review });
    }
    of(book) {
        return this.all.filter((one) => one.book === book && !one.deleted);
    }
    bookOf(id) {
        return this.all.find((one) => String(one.id) === id)?.book;
    }
    visible(book) {
        return this.of(book).filter(({ hidden }) => !hidden);
    }
    average(book) {
        const shown = this.visible(book);
        if (shown.length < AVERAGE_FROM) return;
        const mean = shown.reduce((sum, { stars }) => sum + stars, 0) / shown.length;
        return Math.round(mean * 10) / 10;
    }
    /** 선물한 책은 받은 사람이 쓴다. 지운 책에는 다시 쓰지 못한다. */
    canWrite(user, book) {
        const received = this.orders.all.some(
            (order) =>
                order.done === 'confirmed' &&
                (order.gift ? order.gift.to : order.owner) === user.id &&
                this.orders.left(order).some(({ id }) => id === book)
        );
        return received && !this.all.some((one) => one.book === book && one.by === user.id);
    }
    #check(stars, text) {
        if (![1, 2, 3, 4, 5].includes(stars)) throw new Refusal('별점을 고르세요.');
        if (text.length < SHORTEST) throw new Refusal('후기는 10자 이상 적으세요.');
    }
    write(user, book, stars, typed) {
        const text = typed.trim();
        if (!this.canWrite(user, book))
            throw new Refusal('구매를 확정한 책에 한 번만 쓸 수 있습니다.');
        this.#check(stars, text);
        const reward = text.length >= LONG ? REWARD.long : REWARD.short;
        this.import({ book, by: user.id, stars, text, reward });
        const until = addDays(this.calendar.today, REWARD_DAYS);
        this.points.give(user, reward, until, '후기 적립');
        return reward;
    }
    #mine(user, id) {
        const review = this.all.find((one) => String(one.id) === id && !one.deleted);
        if (review?.by !== user.id) throw new Refusal('내 후기만 고치거나 지울 수 있습니다.');
        return review;
    }
    rewrite(user, id, stars, typed) {
        const review = this.#mine(user, id);
        const text = typed.trim();
        this.#check(stars, text);
        Object.assign(review, { stars, text, edited: true });
    }
    remove(user, id) {
        const review = this.#mine(user, id);
        review.deleted = true;
        if (review.reward) this.points.take(user, REWARD.short, '후기 삭제');
    }
    toggle(id) {
        const review = this.all.find((one) => String(one.id) === id && !one.deleted);
        if (!review) throw new Refusal('없는 후기입니다', 404);
        review.hidden = !review.hidden;
        return review.hidden;
    }
}
