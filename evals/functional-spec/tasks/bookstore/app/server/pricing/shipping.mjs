const REGULAR_BONUS = 10_000;

/** 무료 배송 기준은 등급마다 다르다. 단골은 새싹의 기준을 따라 움직인다. */
export function freeFrom({ grade, freeFrom: standard }) {
    if (grade === 'top') return 0;
    if (grade === 'regular') return Math.max(0, standard - REGULAR_BONUS);
    return standard;
}

/** `discounted`는 묶음 할인과 쿠폰을 빼고 포인트는 빼지 않은 책값이다. */
export function baseShipping(discounted, policy) {
    return discounted >= freeFrom(policy) ? 0 : policy.shippingFee;
}
export function shippingOf({ discounted, parcels, island, coupon, policy }) {
    const base = coupon ? 0 : baseShipping(discounted, policy);
    const split = (parcels - 1) * policy.splitFee;
    return base + split + (island ? parcels * policy.islandFee : 0);
}
