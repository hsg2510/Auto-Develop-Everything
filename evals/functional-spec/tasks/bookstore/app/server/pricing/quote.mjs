import { Refusal } from '../core/refusal.mjs';
import { GRADES } from '../members/grade.mjs';
import { groupParcels } from '../orders/parcels.mjs';
import { bundleOff } from './bundle.mjs';
import { couponTarget, meetsMinimum } from './coupons.mjs';
import { shippingOf } from './shipping.mjs';

const POINT_UNIT = 100;
const POINT_MIN = 1000;
const PREORDER_BONUS = 500;

export function checkPoints(points, balance, discounted) {
    if (points === 0) return;
    if (!Number.isInteger(points) || points < POINT_MIN || points % POINT_UNIT !== 0)
        throw new Refusal('포인트는 1,000점부터 100점 단위로 씁니다.');
    if (points > balance) throw new Refusal('가진 포인트보다 많습니다.');
    if (points > discounted / 2)
        throw new Refusal('포인트는 할인한 책값의 절반까지 쓸 수 있습니다.');
}

/** 10점 아래는 버린다. 예약 책은 권마다 더 준다. */
export function earnOf(lines, paid, grade) {
    const preorders = lines
        .filter(({ preorder }) => preorder)
        .reduce((sum, { count }) => sum + count, 0);
    return (
        Math.floor((Math.max(0, paid) * GRADES[grade].rate) / 1000) * 10 +
        preorders * PREORDER_BONUS
    );
}

/** 책값 → 묶음 할인 → 쿠폰 → 배송비 → 포장비 → 포인트 순서로 셈한다. */
export function quote({ lines, coupon, shippingCoupon, points = 0, delivery, policy }) {
    const goods = lines.reduce((sum, { price, count }) => sum + price * count, 0);
    const bundled = bundleOff(lines);
    const bundle = lines.reduce((sum, { id, count }) => sum + (bundled.get(id) ?? 0) * count, 0);
    const target = coupon ? couponTarget(lines, bundled, coupon) : 0;
    const applies = coupon !== undefined && meetsMinimum(coupon, target);
    const off = applies ? coupon.off(target) : 0;
    const discounted = goods - bundle - off;
    const shipping = shippingOf({
        discounted,
        parcels: groupParcels(lines, delivery.split).length,
        island: delivery.island,
        coupon: shippingCoupon,
        policy,
    });
    const wrap = delivery.gift ? policy.wrapFee : 0;
    const due = discounted + shipping + wrap;
    return {
        goods,
        bundle,
        off,
        applies,
        discounted,
        shipping,
        wrap,
        points,
        due,
        total: due - points,
        earn: earnOf(lines, discounted - points, policy.grade),
    };
}
