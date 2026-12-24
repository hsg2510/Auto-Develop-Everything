import { Refusal } from './web.mjs';

export const EACH_LIMIT = 5;
export const FREE_FROM = 30_000;
export const SHIPPING = 3000;
export const ISLAND = 3000;
const POINT_UNIT = 100;
const POINT_MIN = 1000;

/** `target`은 할인 제외 도서를 뺀 금액이다. */
const coupons = {
    WELCOME10: {
        label: '첫 주문 10% 할인',
        once: true,
        from: 10_000,
        off: (target) => Math.min(Math.floor(target / 10), 5000),
    },
    BOOK3000: { label: '3,000원 할인', from: 20_000, off: () => 3000 },
    SUMMER: { label: '여름 할인', until: '2026-08-31', from: 0, off: () => 2000 },
};

export function couponOff(code, target, user, today) {
    if (!code) return 0;
    const coupon = coupons[code];
    if (!coupon) throw new Refusal('없는 쿠폰입니다.');
    if (coupon.until && today > coupon.until) throw new Refusal('기간이 지난 쿠폰입니다.');
    if (coupon.once && user.coupons.includes(code)) throw new Refusal('이미 쓴 쿠폰입니다.');
    if (target < coupon.from)
        throw new Refusal(
            `할인할 수 있는 책을 ${coupon.from.toLocaleString('ko')}원어치 이상 담아야 합니다.`
        );
    return coupon.off(target);
}
function checkPoints(points, user, discounted) {
    if (points === 0) return;
    if (!Number.isInteger(points) || points < POINT_MIN || points % POINT_UNIT !== 0)
        throw new Refusal('포인트는 1,000점부터 100점 단위로 씁니다.');
    if (points > user.points) throw new Refusal('가진 포인트보다 많습니다.');
    if (points > discounted / 2) throw new Refusal('포인트는 책값의 절반까지 쓸 수 있습니다.');
}
/** 책값 → 쿠폰 → 포인트 → 배송비 순서로 셈한다. */
export function quote({ lines, code = '', points = 0, island = false, user, today }) {
    const goods = lines.reduce((sum, { book, count }) => sum + book.price * count, 0);
    const target = lines
        .filter(({ book }) => !book.fixed)
        .reduce((sum, { book, count }) => sum + book.price * count, 0);
    const off = couponOff(code, target, user, today);
    const discounted = goods - off;
    checkPoints(points, user, discounted);
    const shipping = (discounted >= FREE_FROM ? 0 : SHIPPING) + (island ? ISLAND : 0);
    const paid = discounted - points;
    return { goods, off, points, shipping, total: paid + shipping, earn: Math.floor((paid * 0.05) / 10) * 10 };
}
