import { Refusal } from '../core/refusal.mjs';
import { bundleOff } from '../pricing/bundle.mjs';
import { coupons } from '../pricing/coupons.mjs';
import { checkPoints, quote } from '../pricing/quote.mjs';
import { baseShipping } from '../pricing/shipping.mjs';
import { createParcels, groupParcels } from './parcels.mjs';

const MESSAGE_LIMIT = 50;
const FIRST_NUMBER = 1001;

export class Orders {
    constructor({ calendar, settings, box, points, events, people }) {
        Object.assign(this, { calendar, settings, box, points, events, people });
        this.all = [];
        this.next = FIRST_NUMBER;
    }
    /** `cart`는 이미 주문한 권수를 이 객체에 물으므로 나중에 잇는다. */
    connect({ cart, catalog }) {
        this.cart = cart;
        this.catalog = catalog;
    }
    of(user) {
        return this.all.filter(({ owner }) => owner === user.id);
    }
    get(user, id) {
        const order = this.all.find((one) => String(one.id) === id);
        if (!order || (user.role === 'customer' && order.owner !== user.id))
            throw new Refusal('볼 수 없는 주문입니다', 404);
        return order;
    }
    /** 취소하거나 반품하지 않고 남은 책 */
    left(order) {
        return order.lines
            .map((line) => ({ ...line, count: line.count - line.cancelled - line.returned }))
            .filter(({ count }) => count > 0);
    }
    soldCount(book) {
        return this.#count(this.all, book);
    }
    ordered(user, book) {
        return this.#count(this.of(user), book);
    }
    #count(orders, book) {
        return orders
            .flatMap((order) => this.left(order))
            .filter(({ id }) => id === book)
            .reduce((sum, { count }) => sum + count, 0);
    }

    #checkGift(user, { gift }, lines) {
        if (!gift) return;
        const to = this.people.find(({ id }) => id === gift.to);
        if (to?.role !== 'customer' || to.id === user.id)
            throw new Refusal('선물 받을 분을 고르세요.');
        if (gift.message.length > MESSAGE_LIMIT)
            throw new Refusal('선물 메시지는 50자까지 적으세요.');
        if (lines.some(({ preorder }) => preorder))
            throw new Refusal('예약 책은 선물할 수 없습니다.');
    }
    canSplit(user) {
        return groupParcels(this.cart.lines(user), true).length > 1;
    }
    /** 주문서의 선택을 검사하고 금액을 셈한다. 아직 아무것도 바꾸지 않는다. */
    plan(user, choice) {
        const lines = this.cart.lines(user);
        if (lines.length === 0) throw new Refusal('주문할 수 있는 책이 없습니다.');
        this.#checkGift(user, choice, lines);
        const delivery = {
            gift: Boolean(choice.gift),
            island: !choice.gift && Boolean(choice.island),
            split: Boolean(choice.split),
        };
        const policy = { ...this.settings.values, grade: user.grade };
        const coupon = this.box.pick(user, choice.coupon, 'order');
        const shippingCoupon = this.box.pick(user, choice.shippingCoupon, 'shipping');
        const isFirstOrder = this.of(user).every(({ done }) => done === 'cancelled');
        if (coupon) this.box.check(coupon, { lines, bundled: bundleOff(lines), isFirstOrder });
        const sum = quote({
            lines,
            coupon: coupon && coupons[coupon.code],
            shippingCoupon,
            points: choice.points,
            delivery,
            policy,
        });
        if (shippingCoupon && baseShipping(sum.discounted, policy) === 0)
            throw new Refusal('기본 배송비가 이미 무료라서 배송비 쿠폰을 쓸 수 없습니다.');
        checkPoints(choice.points, this.points.balance(user), sum.discounted);
        return { lines, delivery, policy, coupon, shippingCoupon, sum };
    }
    /** `expected`는 손님이 화면에서 본 금액이다. 그사이 달라졌으면 주문하지 않는다. */
    place(user, choice) {
        const { lines, delivery, policy, coupon, shippingCoupon, sum } = this.plan(user, choice);
        if (choice.expected !== undefined && choice.expected !== sum.total)
            throw new Refusal('낼 돈이 바뀌었습니다. 금액을 확인하고 다시 주문하세요.');
        const id = this.next++;
        const order = {
            id,
            owner: user.id,
            date: this.calendar.today,
            lines: lines.map((line) => ({ ...line, cancelled: 0, returned: 0 })),
            parcels: createParcels(lines, delivery),
            delivery,
            policy,
            coupon: coupon && { id: coupon.id, code: coupon.code },
            shippingCoupon: shippingCoupon?.id,
            gift: choice.gift && { ...choice.gift, state: 'offered', date: this.calendar.today },
            sum,
            cash: sum.total,
            points: sum.points,
            slices: this.points.take(user, sum.points, `주문 ${id}에 사용`),
            refunds: [],
        };
        this.box.use(coupon, id);
        this.box.use(shippingCoupon, id);
        for (const line of lines) this.catalog.take(line.id, line.count);
        this.cart.removeOrdered(user, lines);
        if (!delivery.gift) user.lastIsland = delivery.island;
        this.all.unshift(order);
        this.events.emit('order.placed', { order, user });
        return order;
    }
}
