import { daysBetween } from '../core/calendar.mjs';
import { Refusal } from '../core/refusal.mjs';
import { bundleOff } from '../pricing/bundle.mjs';
import { coupons, couponTarget, meetsMinimum } from '../pricing/coupons.mjs';
import { earnOf, quote } from '../pricing/quote.mjs';
import { isBeforeSending } from './parcels.mjs';

export const RETURN_DAYS = 7;
export const REASONS = { mind: '마음이 바뀜', damaged: '책에 문제가 있음' };

/** 주문한 책을 덜어 내고 남은 책으로 다시 셈해 돌려줄 돈을 정한다. */
export class Refunds {
    constructor({ calendar, orders, points, box, catalog, events, people }) {
        Object.assign(this, { calendar, orders, points, box, catalog, events, people });
    }
    #inParcels(order, isWanted) {
        const books = new Set(
            order.parcels.filter((parcel) => isWanted(parcel)).flatMap(({ books: ids }) => ids)
        );
        return this.orders.left(order).filter(({ id }) => books.has(id));
    }
    cancellable(order) {
        if (order.done || order.request || order.gift?.state === 'taken') return [];
        return this.#inParcels(order, isBeforeSending);
    }
    returnable(order) {
        if (order.done || order.request || order.returnRefused) return [];
        return this.#inParcels(
            order,
            ({ state, arrivedOn }) =>
                state === 'arrived' && daysBetween(arrivedOn, this.calendar.today) < RETURN_DAYS
        );
    }
    /** 화면에서 적은 책마다의 권수를 검사한다. */
    picks(available, countOf) {
        const picks = new Map();
        for (const { id, title, count } of available) {
            const typed = (countOf(id) ?? '').trim();
            const wanted = typed === '' ? 0 : Number(typed);
            if (!Number.isInteger(wanted) || wanted < 0 || wanted > count)
                throw new Refusal(`‘${title}’은(는) 0권부터 ${count}권까지 적으세요.`);
            if (wanted > 0) picks.set(id, wanted);
        }
        if (picks.size === 0) throw new Refusal('한 권 이상 고르세요.');
        return picks;
    }

    #after(order, rest, kind) {
        const policy = order.coupon && coupons[order.coupon.code];
        const keeps =
            policy !== undefined &&
            meetsMinimum(policy, couponTarget(rest, bundleOff(rest), policy));
        const sum = quote({
            lines: rest,
            coupon: keeps ? policy : undefined,
            shippingCoupon: order.shippingCoupon,
            points: order.points,
            delivery: order.delivery,
            policy: order.policy,
        });
        if (kind === 'return') sum.shipping = order.sum.shipping;
        if (rest.length === 0) {
            sum.shipping = kind === 'return' ? order.sum.shipping : 0;
            sum.wrap = kind === 'return' ? order.sum.wrap : 0;
        }
        sum.due = sum.discounted + sum.shipping + sum.wrap;
        return { sum, losesCoupon: policy !== undefined && !keeps };
    }
    /** 돌려줄 돈을 셈만 한다. 낸 돈에서 먼저 돌려주고 모자라면 포인트로 돌려준다. */
    estimate(order, picks, { kind, reason }) {
        const rest = this.orders
            .left(order)
            .map((line) => ({ ...line, count: line.count - (picks.get(line.id) ?? 0) }))
            .filter(({ count }) => count > 0);
        const { sum, losesCoupon } = this.#after(order, rest, kind);
        const value = order.sum.due - sum.due;
        const fee = kind === 'return' && reason === 'mind' ? order.policy.returnFee : 0;
        const refund = value - fee;
        if (refund <= 0)
            throw new Refusal(
                '남은 책으로 할인과 배송비를 다시 셈하면 돌려드릴 돈이 없습니다. 권수를 바꿔 보세요.'
            );
        const cash = Math.min(refund, order.cash);
        return { fee, cash, points: refund - cash, sum, rest, losesCoupon };
    }
    #settle(order, picks, plan, { kind, reason }) {
        const owner = this.people.find(({ id }) => id === order.owner);
        const field = kind === 'cancel' ? 'cancelled' : 'returned';
        const books = [];
        for (const line of order.lines) {
            const count = picks.get(line.id) ?? 0;
            if (count === 0) continue;
            line[field] += count;
            books.push(`${line.title} ${count}권`);
            if (reason !== 'damaged') this.catalog.putBack(line.id, count);
        }
        const feeInCash = Math.min(plan.fee, order.cash - plan.cash);
        order.cash -= plan.cash + feeInCash;
        order.points -= plan.points + plan.fee - feeInCash;
        this.points.giveBack(owner, order.slices, plan.points, `주문 ${order.id} 환불`);
        const earn = earnOf(plan.rest, plan.sum.discounted - order.points, order.policy.grade);
        order.sum = { ...plan.sum, points: order.points, total: order.cash, earn };
        if (plan.losesCoupon) {
            if (kind === 'cancel') this.box.giveBack(order.coupon.id);
            order.coupon = undefined;
        }
        const { cash, points, fee } = plan;
        order.refunds.push({ date: this.calendar.today, kind, books, cash, points, fee });
        this.events.emit('order.refunded', { order, cash });
    }
    cancel(order, picks) {
        const isAll = this.orders.left(order).every(({ id, count }) => picks.get(id) === count);
        if (order.gift && !isAll)
            throw new Refusal('선물은 나눠서 취소할 수 없습니다. 전부 고르세요.');
        const plan = this.estimate(order, picks, { kind: 'cancel' });
        this.#settle(order, picks, plan, { kind: 'cancel' });
        if (!isAll) return;
        this.box.giveBack(order.shippingCoupon);
        order.done = 'cancelled';
    }
    cancelAll(order) {
        this.cancel(order, new Map(this.orders.left(order).map(({ id, count }) => [id, count])));
    }

    checkReason(order, reason) {
        if (!Object.hasOwn(REASONS, reason)) throw new Refusal('반품하는 까닭을 고르세요.');
        if (order.gift && reason === 'mind')
            throw new Refusal('선물은 책에 문제가 있을 때만 반품할 수 있습니다.');
    }
    request(order, picks, reason) {
        this.checkReason(order, reason);
        this.estimate(order, picks, { kind: 'return', reason });
        order.request = { picks, reason, date: this.calendar.today };
    }
    #pending(order) {
        if (!order.request) throw new Refusal('반품 신청이 없는 주문입니다.');
        return order.request;
    }
    accept(order) {
        const { picks, reason } = this.#pending(order);
        const plan = this.estimate(order, picks, { kind: 'return', reason });
        order.request = undefined;
        this.#settle(order, picks, plan, { kind: 'return', reason });
        if (plan.rest.length === 0) order.done = 'returned';
        this.events.emit('return.accepted', { order });
    }
    refuse(order, typed) {
        this.#pending(order);
        const why = typed.trim();
        if (why === '') throw new Refusal('거절하는 까닭을 적으세요.');
        order.request = undefined;
        order.returnRefused = why;
        this.events.emit('return.refused', { order, why });
    }
}
