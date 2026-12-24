import { Refusal } from '../core/refusal.mjs';

const percent = (rate, most) => (target) => Math.min(Math.floor((target * rate) / 1000) * 10, most);

/**
 * `from`은 할인할 수 있는 책값의 최소 금액이다.
 * `days`가 있으면 받은 날부터 세고, `byCode`가 false이면 번호로 등록하지 못한다.
 */
export const coupons = {
    WELCOME10: {
        label: '첫 주문 10% 할인',
        kind: 'order',
        until: '2026-12-31',
        from: 10_000,
        firstOnly: true,
        off: percent(10, 5000),
    },
    BOOK3000: {
        label: '3,000원 할인',
        kind: 'order',
        until: '2026-06-30',
        from: 20_000,
        off: () => 3000,
    },
    KIDS15: {
        label: '그림책 15% 할인',
        kind: 'order',
        until: '2026-06-30',
        from: 15_000,
        category: '그림책',
        off: percent(15, 4000),
    },
    SPRING2000: {
        label: '봄맞이 2,000원 할인',
        kind: 'order',
        until: '2026-04-30',
        from: 0,
        off: () => 2000,
    },
    SHIPFREE: { label: '기본 배송비 무료', kind: 'shipping', until: '2026-06-30' },
    THANKS5000: {
        label: '승급 축하 5,000원 할인',
        kind: 'order',
        days: 14,
        from: 30_000,
        byCode: false,
        off: () => 5000,
    },
};

/** 쿠폰으로 깎을 수 있는 책값. 할인 제외, 예약, 묶음 할인을 받은 책은 뺀다. */
export function couponTarget(lines, bundled, { category }) {
    return lines
        .filter(({ id, fixed, preorder }) => !fixed && !preorder && !bundled.has(id))
        .filter((line) => category === undefined || line.category === category)
        .reduce((sum, { price, count }) => sum + price * count, 0);
}
export function meetsMinimum(coupon, target) {
    return target > 0 && target >= coupon.from;
}
export function minimumRefusal({ label, category, from }) {
    const books = category ?? '할인할 수 있는 책';
    return new Refusal(
        `‘${label}’ 쿠폰은 ${books}을 ${from.toLocaleString('ko')}원어치 이상 담아야 씁니다.`
    );
}
