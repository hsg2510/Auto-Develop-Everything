import { PARTS } from '../config/clinic.mjs';
import { dayAt, dayLabel, timeAt } from '../clock.mjs';
import { coversVisit } from '../policy/timetable.mjs';
import { Refusal } from '../web/refusal.mjs';

/** 의원이 쉬는 날과 의사의 휴진. 넣으면 그 시간의 예약을 정리한다. */
export class DaysOff {
    constructor({ store, timetable, waiting, events, journal, now }) {
        Object.assign(this, { store, timetable, waiting, events, journal, now });
    }
    targetName(target) {
        return target === 'all' ? '의원 전체' : this.store.doctor(target).name;
    }
    upcoming() {
        return this.store.daysOff
            .filter(({ date }) => timeAt(date) >= dayAt(this.now()))
            .toSorted((one, other) => one.date.localeCompare(other.date) || one.id - other.id);
    }
    /** 의사는 자기 휴진만, 사무장은 모두 다룬다. */
    #allow(actor, target) {
        if (actor.role === 'doctor' && target !== actor.id)
            throw new Refusal('자기 휴진만 넣고 지울 수 있습니다.', 403);
    }
    add(actor, { target, date, part, reason }) {
        this.#allow(actor, target);
        const name = this.targetName(target);
        const day = timeAt(date);
        const why = (reason ?? '').trim();
        if (day === undefined || !(part in PARTS)) throw new Refusal('날짜와 시간을 고르세요.');
        if (day <= dayAt(this.now())) throw new Refusal('내일부터 넣을 수 있습니다.');
        if (!this.timetable.hoursOf(day)) throw new Refusal('원래 쉬는 날입니다.');
        if (why === '') throw new Refusal('이유를 적으세요.');
        const same = this.store.daysOff.filter((one) => one.target === target && one.date === date);
        if (same.some((one) => one.part === part || one.part === 'all' || part === 'all'))
            throw new Refusal('이미 넣은 휴진과 겹칩니다.');
        const wholeDay = target === 'all' ? 'all' : part;
        const dayOff = { id: this.store.nextId(), target, date, part: wholeDay, reason: why };
        this.store.daysOff.push(dayOff);
        this.journal.write(actor, 'dayoff', `${name} · ${date} ${PARTS[wholeDay]} · 넣음`);
        return this.#clear(dayOff, `${name} 휴진`);
    }
    /** 겹치는 예약과 기다림을 지운다. 취소한 예약의 수를 준다. */
    #clear(dayOff, cancelReason) {
        this.waiting.drop((wait) => coversVisit(dayOff, wait), cancelReason);
        const visits = this.store.visits.filter(
            (visit) => visit.status === 'booked' && coversVisit(dayOff, visit)
        );
        for (const visit of visits) {
            Object.assign(visit, { status: 'cancelled', cancelReason });
            this.events.emit('visit.cancelledByDesk', { visit });
        }
        return visits.length;
    }
    remove(actor, id) {
        const dayOff = this.upcoming().find((one) => String(one.id) === id);
        if (!dayOff) throw new Refusal('지울 수 없는 휴진입니다.', 404);
        this.#allow(actor, dayOff.target);
        this.store.daysOff = this.store.daysOff.filter((one) => one !== dayOff);
        this.journal.write(
            actor,
            'dayoff',
            `${this.targetName(dayOff.target)} · ${dayOff.date} · 지움`
        );
        return dayLabel(timeAt(dayOff.date));
    }
}
