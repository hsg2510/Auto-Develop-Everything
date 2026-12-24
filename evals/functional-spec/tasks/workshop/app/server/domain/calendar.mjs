import { Refusal } from '../web.mjs';

const NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const DAY = 86_400_000;
const MONDAY = 1;

function parse(day) {
    return new Date(`${day}T00:00:00Z`);
}
export function weekday(day) {
    return parse(day).getUTCDay();
}
export function addDays(day, count) {
    return new Date(parse(day).getTime() + count * DAY).toISOString().slice(0, 10);
}
export function daysBetween(from, to) {
    return Math.round((parse(to) - parse(from)) / DAY);
}
export function dayLabel(day) {
    const date = parse(day);
    return `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일(${NAMES[date.getUTCDay()]})`;
}

export class Calendar {
    constructor(data, events, now) {
        this.data = data;
        this.events = events;
        this.today = now.slice(0, 10);
        this.hour = Number(now.slice(11, 13));
    }
    isOpen(day) {
        return weekday(day) !== MONDAY && !this.data.closedDays.includes(day);
    }
    nextOpen(day) {
        let found = day;
        while (!this.isOpen(found)) found = addDays(found, 1);
        return found;
    }
    /** 오늘부터 이레. */
    week() {
        return Array.from({ length: 7 }, (_none, at) => addDays(this.today, at));
    }
    close(day) {
        if (!/^\d{4}-\d{2}-\d{2}$/u.test(day ?? '')) throw new Refusal('날짜를 고르세요.');
        if (day <= this.today) throw new Refusal('내일부터 고를 수 있습니다.');
        if (!this.isOpen(day)) throw new Refusal('이미 쉬는 날입니다.');
        if (this.data.classes.some((one) => one.date === day && one.students.length > 0)) {
            throw new Refusal('강습을 신청한 사람이 있어 쉴 수 없습니다.');
        }
        this.data.closedDays.push(day);
        this.data.closedDays.sort();
        this.events.emit('day.closed', { day });
    }
    reopen(day) {
        this.data.closedDays = this.data.closedDays.filter((one) => one !== day);
    }
}
