import { addDays } from '../core/calendar.mjs';
import { Refusal } from '../core/refusal.mjs';

const MOST_DAYS = 7;
const WARNING_DAYS = 7;

/** 하루를 마감하고 다음 영업일을 연다. 날짜에 걸린 일은 모두 여기에서 처리한다. */
export class Closing {
    constructor({ calendar, delivery, points, grades, alerts, people }) {
        Object.assign(this, { calendar, delivery, points, grades, alerts });
        this.customers = people.filter(({ role }) => role === 'customer');
        this.log = [];
    }
    close(days, isChecked) {
        if (!isChecked) throw new Refusal('오늘 할 일을 확인했다고 표시하세요.');
        if (!Number.isInteger(days) || days < 1 || days > MOST_DAYS)
            throw new Refusal('하루부터 7일까지 마감할 수 있습니다.');
        for (let day = 0; day < days; day += 1) this.#turn();
    }
    /** 저절로 확정한 금액이 그날의 등급 심사에 들어가도록 확정을 먼저 한다. */
    #turn() {
        this.calendar.turn();
        const { today } = this.calendar;
        const released = this.delivery.release();
        const expiredGifts = this.delivery.expireGifts();
        const confirmed = this.delivery.confirmOverdue().length;
        const expiredPoints = this.customers.reduce(
            (sum, user) => sum + this.points.expire(user),
            0
        );
        const lowered = this.calendar.isFirstOfMonth
            ? this.customers.filter((user) => this.grades.review(user)).length
            : 0;
        for (const user of this.customers) this.#warn(user);
        this.log.unshift({ today, released, expiredGifts, confirmed, expiredPoints, lowered });
    }
    #warn(user) {
        const amount = this.points.expiringOn(user, addDays(this.calendar.today, WARNING_DAYS));
        if (amount === 0) return;
        this.alerts.send(
            user.id,
            `${amount.toLocaleString('ko')}점이 7일 뒤에 사라집니다.`,
            '/points'
        );
    }
}
