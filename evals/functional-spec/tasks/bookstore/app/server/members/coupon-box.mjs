import { addDays } from '../core/calendar.mjs';
import { Refusal } from '../core/refusal.mjs';
import { coupons, couponTarget, meetsMinimum, minimumRefusal } from '../pricing/coupons.mjs';

/** 손님이 받은 쿠폰을 담아 둔다. */
export class CouponBox {
    constructor({ calendar }) {
        this.calendar = calendar;
        this.all = [];
        this.next = 1;
    }
    issue(user, code) {
        const { until, days } = coupons[code];
        const last = days ? addDays(this.calendar.today, days) : until;
        const coupon = { id: this.next++, owner: user.id, code, until: last, usedFor: undefined };
        this.all.push(coupon);
        return coupon;
    }
    register(user, typed) {
        const code = typed.trim().toUpperCase();
        const known = Object.hasOwn(coupons, code) ? coupons[code] : undefined;
        if (!known || known.byCode === false) throw new Refusal('없는 쿠폰 번호입니다.');
        if (known.until < this.calendar.today) throw new Refusal('기간이 지난 쿠폰입니다.');
        if (this.of(user).some((one) => one.code === code))
            throw new Refusal('이미 받은 쿠폰입니다.');
        this.issue(user, code);
        return known.label;
    }
    of(user) {
        return this.all.filter(({ owner }) => owner === user.id);
    }
    isOpen({ usedFor, until }) {
        return usedFor === undefined && until >= this.calendar.today;
    }
    /** 주문서에서 고를 수 있는 쿠폰. `kind`는 주문 쿠폰과 배송비 쿠폰을 가른다. */
    choices(user, kind) {
        return this.of(user).filter(
            (coupon) => this.isOpen(coupon) && coupons[coupon.code].kind === kind
        );
    }
    pick(user, id, kind) {
        if (!id) return;
        const coupon = this.choices(user, kind).find((one) => String(one.id) === String(id));
        if (!coupon) throw new Refusal('쓸 수 없는 쿠폰입니다.');
        return coupon;
    }
    /** 첫 주문 조건을 먼저 보고 최소 금액을 본다. */
    check({ code }, { lines, bundled, isFirstOrder }) {
        const policy = coupons[code];
        if (policy.firstOnly && !isFirstOrder)
            throw new Refusal('첫 주문에만 쓸 수 있는 쿠폰입니다.');
        if (!meetsMinimum(policy, couponTarget(lines, bundled, policy)))
            throw minimumRefusal(policy);
    }
    use(coupon, order) {
        if (coupon) coupon.usedFor = order;
    }
    giveBack(id) {
        const coupon = this.all.find((one) => one.id === id);
        if (coupon) coupon.usedFor = undefined;
    }
}
