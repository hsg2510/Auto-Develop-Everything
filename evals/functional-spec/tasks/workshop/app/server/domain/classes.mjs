import { Refusal } from '../web.mjs';
import { daysBetween } from './calendar.mjs';

const CANCEL_BEFORE = 2;

export class Classes {
    constructor({ data, calendar, events, flags }) {
        this.data = data;
        this.calendar = calendar;
        this.events = events;
        this.flags = flags;
    }
    find(id) {
        const found = this.data.classes.find((one) => one.id === Number(id));
        if (!found) throw new Refusal('없는 강습입니다', 404);
        return found;
    }
    left(lesson) {
        return lesson.seats - lesson.students.length;
    }
    passed(lesson) {
        return lesson.date < this.calendar.today;
    }
    list({ past, open }) {
        return this.data.classes
            .filter((one) => (past === '1' ? this.passed(one) : !this.passed(one)))
            .filter((one) => open !== '1' || this.left(one) > 0)
            .toSorted((a, b) => a.date.localeCompare(b.date));
    }
    of(user) {
        return this.list({}).filter((one) => one.students.includes(user.id));
    }
    join(user, lesson) {
        if (this.passed(lesson)) throw new Refusal('끝난 강습입니다.');
        if (lesson.students.includes(user.id)) throw new Refusal('이미 신청했습니다.');
        if (this.left(lesson) <= 0) throw new Refusal('자리가 다 찼습니다.');
        if (lesson.needsTraining && !user.trained) {
            throw new Refusal('안전 교육을 마친 사람만 들을 수 있습니다.');
        }
        const booked = this.data.bookings.some(
            (one) => one.who === user.id && one.date === lesson.date && one.slot === lesson.slot
        );
        if (booked) throw new Refusal('그 시간에 작업대를 예약했습니다.');
        lesson.students.push(user.id);
    }
    queue(user, lesson) {
        if (!this.flags.waitlist || this.left(lesson) > 0) {
            throw new Refusal('기다릴 수 없는 강습입니다.');
        }
        if (!lesson.waiting.includes(user.id)) lesson.waiting.push(user.id);
    }
    cancelable(lesson) {
        return daysBetween(this.calendar.today, lesson.date) >= CANCEL_BEFORE;
    }
    cancel(user, lesson) {
        if (!lesson.students.includes(user.id)) throw new Refusal('신청하지 않은 강습입니다.');
        if (!this.cancelable(lesson)) {
            throw new Refusal('강습 하루 전부터는 거둘 수 없습니다.');
        }
        lesson.students = lesson.students.filter((id) => id !== user.id);
        const [next, ...rest] = lesson.waiting;
        if (!this.flags.waitlist || !next) return;
        lesson.waiting = rest;
        lesson.students.push(next);
        this.events.emit('class.seated', { who: next, lesson });
    }
    /** 강습하는 날부터 출석을 적는다. */
    attend(lesson, id, came) {
        if (lesson.date > this.calendar.today) throw new Refusal('아직 하지 않은 강습입니다.');
        if (!lesson.students.includes(id)) throw new Refusal('신청하지 않은 사람입니다.');
        lesson.came = lesson.came.filter((one) => one !== id);
        if (!came) return;
        lesson.came.push(id);
        this.events.emit('class.attended', { who: id, lesson });
    }
}
