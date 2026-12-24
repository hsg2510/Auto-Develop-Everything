import { dateLabel } from '../core/calendar.mjs';
import { coupons } from '../pricing/coupons.mjs';
import { freeFrom } from '../pricing/shipping.mjs';
import { dots, esc, field, list, table, won } from '../web/html.mjs';
import { GRADES } from './grade.mjs';

export function pointsPage(shop, user) {
    const { label, rate } = GRADES[user.grade];
    const next = shop.grades.toNext(user);
    const lots = shop.points
        .lotsOf(user)
        .map(({ left, until }) => `${dots(left)} · ${dateLabel(until)}까지`);
    const rows = shop.points
        .historyOf(user)
        .map(({ date, why, change, balance }) => [
            dateLabel(date),
            esc(why),
            `${change > 0 ? '+' : ''}${dots(change)}`,
            dots(balance),
        ]);
    return `<h1>포인트와 등급</h1><p>${label} · 적립 ${rate}%</p><p>최근 90일 동안 확정한 금액 ${won(shop.grades.recent(user))}</p>${next ? `<p>${next.label}까지 ${won(next.amount)} 남았습니다.</p>` : ''}<h2>쓸 수 있는 포인트</h2><p>${dots(shop.points.balance(user))}</p>${list(lots)}${table('포인트 내역', ['날짜', '내용', '변화', '남은 포인트'], rows)}`;
}

function couponState(shop, coupon) {
    if (coupon.usedFor !== undefined) return `주문 ${coupon.usedFor}에 씀`;
    return shop.box.isOpen(coupon) ? '쓸 수 있음' : '기간 지남';
}
export function couponsPage(shop, user) {
    const rows = shop.box.of(user).map((coupon) => {
        const { label, from = 0 } = coupons[coupon.code];
        return [
            esc(label),
            from > 0 ? `${won(from)}부터` : '-',
            `${dateLabel(coupon.until)}까지`,
            couponState(shop, coupon),
        ];
    });
    const heads = ['쿠폰', '최소 책값', '기간', '상태'];
    return `<h1>쿠폰함</h1><form method="post" action="/coupons">${field('쿠폰 번호', 'code', '')}<button>등록하기</button></form>${rows.length > 0 ? table('받은 쿠폰', heads, rows) : '<p>받은 쿠폰이 없습니다.</p>'}`;
}

export function alertsPage(shop, user) {
    const items = shop.alerts
        .open(user)
        .map(
            ({ date, text, link, read }) =>
                `${read ? '' : '<strong>새 알림</strong> '}${dateLabel(date)} · <a href="${link}">${esc(text)}</a>`
        );
    return `<h1>알림</h1>${items.length > 0 ? list(items) : '<p>알림이 없습니다.</p>'}`;
}

export function helpPage(shop) {
    const { values } = shop.settings;
    const rows = Object.entries(GRADES).map(([grade, { label, rate, from }]) => {
        const free = freeFrom({ ...values, grade });
        return [
            label,
            from > 0 ? `최근 90일 ${won(from)}부터` : '-',
            `${rate}%`,
            free > 0 ? `${won(free)}부터` : '언제나',
        ];
    });
    const fees = [
        `기본 배송비는 ${won(values.shippingFee)}입니다.`,
        `제주·섬 지역은 꾸러미마다 ${won(values.islandFee)}을 더 받습니다.`,
        `예약 책과 나눠 받으면 꾸러미가 늘 때마다 ${won(values.splitFee)}을 더 받습니다.`,
    ];
    const returns = [
        '도착한 날의 다음 날부터 7일째 되는 날까지 신청할 수 있습니다.',
        `마음이 바뀌어 돌려보내면 반품 배송비 ${won(values.returnFee)}을 뺍니다.`,
    ];
    return `<h1>이용 안내</h1>${table('등급', ['등급', '기준', '적립', '무료 배송'], rows)}<h2>배송비</h2>${list(fees)}<h2>반품</h2>${list(returns)}<h2>포인트</h2>${list(['먼저 사라지는 포인트부터 씁니다.', '포인트는 구매를 확정하면 쌓입니다.'])}`;
}
