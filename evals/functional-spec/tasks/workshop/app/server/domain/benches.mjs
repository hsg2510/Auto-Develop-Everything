import { Refusal } from '../web.mjs';
import { dayLabel, weekday } from './calendar.mjs';

const BOOKINGS = 3;
export const BENCHES = {
    wood: { name: '목공 작업대', seats: 3 },
    metal: { name: '금속 작업대', seats: 3 },
    clay: { name: '도자 작업대', seats: 2 },
};
const SLOTS = {
    morning: { name: '오전', start: 10 },
    afternoon: { name: '오후', start: 14 },
    evening: { name: '저녁', start: 18 },
};
const NIGHT = { night: { name: '야간', start: 21 } };
const SUNDAY = 0;
const SATURDAY = 6;

export class Benches {
    constructor({ data, calendar, flags }) {
        this.data = data;
        this.calendar = calendar;
        this.slots = flags.night ? { ...SLOTS, ...NIGHT } : SLOTS;
    }
    at(bench, date, slot) {
        return this.data.bookings.filter(
            (one) => one.bench === bench && one.date === date && one.slot === slot
        );
    }
    /** 강습을 듣는 사람이 있으면 그 작업대는 한 자리만 남긴다. */
    seatsLeft(bench, date, slot) {
        const lesson = this.data.classes.some(
            (one) =>
                one.bench === bench &&
                one.date === date &&
                one.slot === slot &&
                one.students.length > 0
        );
        const seats = lesson ? 1 : BENCHES[bench].seats;
        return Math.max(0, seats - this.at(bench, date, slot).length);
    }
    /** 고를 수 없는 까닭. 없으면 고를 수 있다. */
    closed(date, slot) {
        const { start } = this.slots[slot];
        if (!this.calendar.isOpen(date)) return '쉬는 날입니다';
        if (weekday(date) === SUNDAY && start >= 18) return '닫는 시간입니다';
        if (date === this.calendar.today && start <= this.calendar.hour) return '지난 시간입니다';
        return '';
    }
    helper(bench, date, slot) {
        const weekend = [SUNDAY, SATURDAY].includes(weekday(date));
        if (bench !== 'metal' || slot !== 'morning' || weekend) return 'none';
        return this.at(bench, date, slot).some((one) => one.helper) ? 'busy' : 'free';
    }
    cell(bench, date, slot) {
        return {
            left: this.seatsLeft(bench, date, slot),
            closed: this.closed(date, slot),
            helper: this.helper(bench, date, slot),
        };
    }
    /** 이레 동안의 모든 칸. 열쇠는 ‘날짜/작업대/시간대’다. */
    cells() {
        const all = {};
        for (const date of this.calendar.week()) {
            for (const bench of Object.keys(BENCHES)) {
                for (const slot of Object.keys(this.slots)) {
                    all[`${date}/${bench}/${slot}`] = this.cell(bench, date, slot);
                }
            }
        }
        return all;
    }
    book(user, { bench, date, slot, helper }) {
        if (!BENCHES[bench] || !this.slots[slot] || !this.calendar.week().includes(date)) {
            throw new Refusal('날짜와 작업대와 시간대를 고르세요.');
        }
        const reason = this.closed(date, slot);
        if (reason) throw new Refusal(`${reason}.`);
        const mine = this.data.bookings.filter((one) => one.who === user.id);
        if (mine.some((one) => one.date === date && one.slot === slot)) {
            throw new Refusal('같은 시간에 이미 예약이 있습니다.');
        }
        const lesson = this.data.classes.some(
            (one) => one.date === date && one.slot === slot && one.students.includes(user.id)
        );
        if (lesson) throw new Refusal('그 시간에 신청한 강습이 있습니다.');
        if (user.role === 'member' && mine.length >= BOOKINGS) {
            throw new Refusal(`앞으로 쓸 예약은 ${BOOKINGS}건까지 할 수 있습니다.`);
        }
        if (this.seatsLeft(bench, date, slot) === 0) throw new Refusal('남은 자리가 없습니다.');
        const called = helper === true && this.helper(bench, date, slot) === 'free';
        this.data.bookings.push({
            id: this.data.next++,
            who: user.id,
            bench,
            date,
            slot,
            helper: called,
        });
    }
    of(user) {
        return this.data.bookings
            .filter((one) => one.who === user.id && one.date >= this.calendar.today)
            .toSorted(
                (a, b) =>
                    a.date.localeCompare(b.date) ||
                    this.slots[a.slot].start - this.slots[b.slot].start
            );
    }
    cancelable(booking) {
        return booking.date > this.calendar.today;
    }
    cancel(user, id) {
        const booking = this.of(user).find((one) => one.id === Number(id));
        if (!booking || !this.cancelable(booking)) throw new Refusal('거둘 수 없는 예약입니다.');
        this.data.bookings = this.data.bookings.filter((one) => one !== booking);
    }
    /** 쉬는 날이 된 날의 예약을 모두 거두고 거둔 예약을 돌려준다. */
    clear(date) {
        const gone = this.data.bookings.filter((one) => one.date === date);
        this.data.bookings = this.data.bookings.filter((one) => one.date !== date);
        return gone;
    }
    label({ bench, date, slot }) {
        return `${dayLabel(date)} ${this.slots[slot].name} ${BENCHES[bench].name}`;
    }
}
