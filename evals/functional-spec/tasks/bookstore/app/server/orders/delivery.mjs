import { addDays, daysBetween } from '../core/calendar.mjs';
import { Refusal } from '../core/refusal.mjs';
import { liveParcels } from './parcels.mjs';

const CONFIRM_DAYS = 7;
const GIFT_DAYS = 7;

/** 꾸러미를 보내는 일부터 구매 확정까지를 다룬다. */
export class Delivery {
    constructor({ calendar, orders, refunds, events, people }) {
        Object.assign(this, { calendar, orders, refunds, events, people });
    }
    parcels(order) {
        return order.done ? [] : liveParcels(order, this.orders.left(order));
    }
    parcel(order, no) {
        const parcel = this.parcels(order).find((one) => String(one.no) === String(no));
        if (!parcel) throw new Refusal('없는 꾸러미입니다', 404);
        return parcel;
    }
    #move(parcel, from, to) {
        if (parcel.state !== from) throw new Refusal('지금은 할 수 없습니다.');
        parcel.state = to;
    }
    send(order, parcel) {
        this.#move(parcel, 'ready', 'shipping');
        this.events.emit('parcel.sent', { order, parcel });
    }
    /** 보낼 수 있는 꾸러미만 보내고 보낸 수를 돌려준다. */
    sendAll(chosen) {
        const ready = chosen.filter(({ parcel }) => parcel.state === 'ready');
        for (const { order, parcel } of ready) this.send(order, parcel);
        return ready.length;
    }
    arrive(order, parcel) {
        this.#move(parcel, 'shipping', 'arrived');
        parcel.arrivedOn = this.calendar.today;
        this.events.emit('parcel.arrived', { order, parcel });
    }

    canConfirm(order) {
        const parcels = this.parcels(order);
        const isAllArrived = parcels.every(({ state }) => state === 'arrived');
        return parcels.length > 0 && isAllArrived && !order.request;
    }
    confirm(order) {
        if (!this.canConfirm(order))
            throw new Refusal('모든 책이 도착하고 반품 신청이 없을 때 확정할 수 있습니다.');
        order.done = 'confirmed';
        const user = this.people.find(({ id }) => id === order.owner);
        this.events.emit('order.confirmed', { order, user, left: this.orders.left(order) });
    }
    /** 마지막 꾸러미가 도착하고 7일이 지난 다음 날 저절로 확정한다. */
    confirmOverdue() {
        const { today } = this.calendar;
        const overdue = this.orders.all.filter((order) => {
            const last = this.parcels(order).map(({ arrivedOn }) => arrivedOn ?? today);
            return (
                this.canConfirm(order) && daysBetween(last.toSorted().at(-1), today) > CONFIRM_DAYS
            );
        });
        for (const order of overdue) this.confirm(order);
        return overdue;
    }
    release() {
        const waiting = this.orders.all
            .flatMap((order) => this.parcels(order))
            .filter(({ state, release }) => state === 'waiting' && release <= this.calendar.today);
        for (const parcel of waiting) parcel.state = 'ready';
        return waiting.length;
    }

    giftsFor(user) {
        return this.orders.all.filter(({ gift }) => gift?.to === user.id);
    }
    #offered(user, id) {
        const order = this.giftsFor(user).find((one) => String(one.id) === id);
        if (order?.gift.state !== 'offered') throw new Refusal('지금은 할 수 없는 선물입니다.');
        return order;
    }
    /** 받는 사람이 고른 지역은 배송에만 쓰고 배송비에는 넣지 않는다. */
    takeGift(user, id, isIsland) {
        const order = this.#offered(user, id);
        order.gift.state = 'taken';
        order.gift.island = isIsland;
        for (const parcel of order.parcels) parcel.state = 'ready';
        this.events.emit('gift.answered', { order, by: user, answer: '받았습니다' });
    }
    declineGift(user, id) {
        const order = this.#offered(user, id);
        this.refunds.cancelAll(order);
        order.gift.state = 'declined';
        this.events.emit('gift.answered', { order, by: user, answer: '사양했습니다' });
    }
    giftDeadline({ gift }) {
        return addDays(gift.date, GIFT_DAYS);
    }
    expireGifts() {
        const late = this.orders.all.filter(
            (order) =>
                !order.done &&
                order.gift?.state === 'offered' &&
                this.giftDeadline(order) < this.calendar.today
        );
        for (const order of late) {
            this.refunds.cancelAll(order);
            order.gift.state = 'expired';
            this.events.emit('gift.expired', { order });
        }
        return late.length;
    }
}
