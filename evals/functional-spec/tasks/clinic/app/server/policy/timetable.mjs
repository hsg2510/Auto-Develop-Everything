import { FEATURES, HOURS, KINDS, NOON, SLOT_MINUTES } from '../config/clinic.mjs';
import { dateKey, dayAt, MINUTE, weekdayOf } from '../clock.mjs';

const PART_RANGE = { all: [0, 24 * 60], morning: [0, NOON], afternoon: [NOON, 24 * 60] };

/** 언제 문을 열고 어느 의사가 쉬는지, 그래서 어떤 시간이 비는지 안다. */
export class Timetable {
    constructor(store) {
        this.store = store;
    }
    isHoliday(day) {
        const date = dateKey(day);
        return this.store.daysOff.some((one) => one.target === 'all' && one.date === date);
    }
    /** 문을 여는 시간. 쉬는 날이면 undefined. */
    hoursOf(day) {
        const weekday = weekdayOf(day);
        if (weekday === 0 || this.isHoliday(day)) return;
        if (weekday === 6) return HOURS.saturday;
        const { night, weekday: hours } = HOURS;
        if (FEATURES.nightClinic && weekday === night.weekday)
            return { ...hours, close: night.close };
        return hours;
    }
    /** 의사가 진료하지 않는 구간을 자정부터 센 분으로 준다. */
    #breaks(doctor, day) {
        const { lunch } = this.hoursOf(day);
        const breaks = lunch ? [lunch] : [];
        const { weekly } = this.store.doctor(doctor);
        if (weekly?.weekday === weekdayOf(day)) breaks.push(PART_RANGE[weekly.part]);
        const date = dateKey(day);
        for (const one of this.store.daysOff)
            if (one.target === doctor && one.date === date) breaks.push(PART_RANGE[one.part]);
        return breaks;
    }
    taken(doctor, start, end, except) {
        return this.store.visits.some(
            (one) =>
                one.doctor === doctor &&
                one.status !== 'cancelled' &&
                one.id !== except &&
                one.start < end &&
                one.end > start
        );
    }
    /** 고를 수 있는 시간. 이미 찬 시간은 `free`가 false다. `after`보다 이른 시간은 뺀다. */
    slots({ doctor, day, kind, after, except }) {
        const hours = this.hoursOf(day);
        if (!hours) return [];
        const { minutes, lastStart = hours.close, watchMinutes = 0 } = KINDS[kind];
        const breaks = this.#breaks(doctor, day);
        const slots = [];
        for (let from = hours.open; from <= lastStart; from += SLOT_MINUTES) {
            const to = from + minutes;
            if (to + watchMinutes > hours.close) break;
            if (breaks.some(([start, end]) => from < end && to > start)) continue;
            const start = dayAt(day) + from * MINUTE;
            if (start < after) continue;
            const end = start + minutes * MINUTE;
            slots.push({ start, end, free: !this.taken(doctor, start, end, except) });
        }
        return slots;
    }
}
/** 휴진을 넣을 때 그 시간과 겹치는 예약을 찾는다. */
export function coversVisit(dayOff, { doctor, start, end }) {
    if (dayOff.target !== 'all' && dayOff.target !== doctor) return false;
    if (dayOff.date !== dateKey(start)) return false;
    const [from, to] = PART_RANGE[dayOff.part].map((minutes) => dayAt(start) + minutes * MINUTE);
    return start < to && end > from;
}
