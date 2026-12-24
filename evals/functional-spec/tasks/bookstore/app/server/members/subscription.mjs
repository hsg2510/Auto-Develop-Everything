import { addDays } from '../core/calendar.mjs';

const PLANS = {
    light: { label: '한 달 한 권', price: 13_000, books: 1 },
    full: { label: '한 달 세 권', price: 35_000, books: 3 },
};
const CYCLE_DAYS = 30;
const GIFT_POINTS = 1000;

/** 정기 구독. `features.subscription`이 켜져 있을 때만 화면에 붙인다. */
export class Subscriptions {
    constructor({ calendar, points }) {
        this.calendar = calendar;
        this.points = points;
        this.all = new Map();
    }
    start(user, plan) {
        const { today } = this.calendar;
        this.all.set(user.id, { plan, next: addDays(today, CYCLE_DAYS) });
        this.points.give(user, GIFT_POINTS, addDays(today, CYCLE_DAYS), '구독 시작 선물');
    }
    stop(user) {
        this.all.delete(user.id);
    }
    page(user) {
        const mine = this.all.get(user.id);
        if (mine)
            return `<h1>정기 구독</h1><p>${PLANS[mine.plan].label} · 다음 배송 ${mine.next}</p>`;
        const plans = Object.values(PLANS).map(
            ({ label, price }) => `<li>${label} · ${price.toLocaleString('ko')}원</li>`
        );
        return `<h1>정기 구독</h1><ul>${plans.join('')}</ul>`;
    }
}
