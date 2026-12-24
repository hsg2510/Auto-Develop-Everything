import { daysBetween } from '../core/calendar.mjs';

/** `from`은 최근 90일 동안 구매를 확정한 금액이다. 낮은 등급부터 적는다. */
export const GRADES = {
    seed: { label: '새싹', rate: 1, from: 0 },
    regular: { label: '단골', rate: 3, from: 100_000 },
    top: { label: '으뜸', rate: 5, from: 300_000 },
};
const ORDER = Object.keys(GRADES);
const WINDOW_DAYS = 90;

export class Grades {
    constructor({ calendar, events }) {
        this.calendar = calendar;
        this.events = events;
    }
    recent({ purchases }) {
        return purchases
            .filter(({ date }) => daysBetween(date, this.calendar.today) <= WINDOW_DAYS)
            .reduce((sum, { amount }) => sum + amount, 0);
    }
    #earned(user) {
        const amount = this.recent(user);
        return ORDER.findLastIndex((grade) => amount >= GRADES[grade].from);
    }
    /** 구매를 확정하면 바로 올린다. */
    addPurchase(user, amount) {
        user.purchases.push({ date: this.calendar.today, amount });
        const earned = this.#earned(user);
        if (earned <= ORDER.indexOf(user.grade)) return;
        user.grade = ORDER[earned];
        this.events.emit('grade.raised', { user });
    }
    /** 달이 바뀔 때 기준에 못 미치면 한 단계만 내린다. */
    review(user) {
        const now = ORDER.indexOf(user.grade);
        if (this.#earned(user) >= now) return false;
        user.grade = ORDER[now - 1];
        this.events.emit('grade.lowered', { user });
        return true;
    }
    toNext(user) {
        const next = ORDER[ORDER.indexOf(user.grade) + 1];
        if (!next) return;
        const { label, from } = GRADES[next];
        return { label, amount: Math.max(0, from - this.recent(user)) };
    }
}
