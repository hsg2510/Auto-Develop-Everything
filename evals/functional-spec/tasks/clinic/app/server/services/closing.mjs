import { dateKey, dayAt, MINUTE, timeAt } from '../clock.mjs';
import { feeOf } from '../policy/fees.mjs';
import { Refusal } from '../web/refusal.mjs';

const mask = (phone) => phone.replace(/-\d{4}-/u, '-****-');

/** 하루를 마감하고 그날의 합계를 낸다. 날짜를 건너뛸 수 없다. */
export class Closing {
    constructor({ store, timetable, journal, now }) {
        Object.assign(this, { store, timetable, journal, now });
    }
    /** 다음에 마감할 날. 오늘까지 모두 마감했으면 undefined. */
    next() {
        let day = dayAt(timeAt(this.store.closings.at(-1).date), 1);
        while (!this.timetable.hoursOf(day)) day = dayAt(day, 1);
        return day <= dayAt(this.now()) ? day : undefined;
    }
    close(actor) {
        const day = this.next();
        if (day === undefined) throw new Refusal('마감할 날이 없습니다.');
        const ends = day + this.timetable.hoursOf(day).close * MINUTE;
        if (this.now() < ends) throw new Refusal('진료 시간이 끝난 뒤에 마감할 수 있습니다.');
        const visits = this.store.visitsOn(day);
        if (visits.some(({ status }) => status === 'arrived' || status === 'seeing'))
            throw new Refusal('진료가 끝나지 않은 환자가 있습니다.');
        for (const visit of visits) if (visit.status === 'booked') visit.status = 'missed';
        this.store.closings.push({ date: dateKey(day), by: actor.name });
        this.journal.write(actor, 'closing', `${dateKey(day)} 마감`);
    }
    reopen(actor) {
        const last = this.store.closings.pop();
        this.journal.write(actor, 'closing', `${last.date} 마감 취소`);
        return last.date;
    }
    /** 최근 마감부터 보여 준다. */
    recent(count) {
        return this.store.closings
            .slice(-count)
            .toReversed()
            .map((one) => ({ ...one, ...this.totals(timeAt(one.date)) }));
    }
    totals(day) {
        const visits = this.store.visitsOn(day);
        const count = (status) => visits.filter((one) => one.status === status).length;
        const done = visits.filter(({ status }) => status === 'done');
        const fees = done.reduce((sum, one) => sum + this.#fee(one), 0);
        return { done: done.length, missed: count('missed'), cancelled: count('cancelled'), fees };
    }
    #fee(visit) {
        return feeOf(visit, this.store.person(visit.patient)).total;
    }
    /** 마감한 날의 명단. 취소한 예약은 넣지 않는다. */
    rows(date) {
        const day = timeAt(date);
        if (!this.store.closings.some((one) => one.date === date))
            throw new Refusal('마감한 날만 내려받을 수 있습니다.', 404);
        return this.store
            .visitsOn(day)
            .filter(({ status }) => status !== 'cancelled')
            .map((visit) => ({
                visit,
                name: this.store.person(visit.patient).name,
                phone: mask(visit.phone),
                fee: visit.status === 'done' ? this.#fee(visit) : 0,
            }));
    }
}
