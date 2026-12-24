const DAY = 86_400_000;
const SEOUL = 9 * 3_600_000;

export function seoulDate(iso) {
    return new Date(Date.parse(iso) + SEOUL).toISOString().slice(0, 10);
}
export function addDays(date, days) {
    return new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
}
export function daysBetween(from, to) {
    return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}
export function monthOf(date) {
    return date.slice(0, 7);
}
export function dateLabel(date) {
    const [year, month, day] = date.split('-').map(Number);
    return `${year}년 ${month}월 ${day}일`;
}
export function monthLabel(month) {
    const [year, number] = month.split('-').map(Number);
    return `${year}년 ${number}월`;
}

/** 책방의 영업일. 마감할 때만 하루씩 넘어간다. */
export class Calendar {
    constructor(today) {
        this.today = today;
    }
    turn() {
        this.today = addDays(this.today, 1);
    }
    get isFirstOfMonth() {
        return this.today.endsWith('-01');
    }
}
