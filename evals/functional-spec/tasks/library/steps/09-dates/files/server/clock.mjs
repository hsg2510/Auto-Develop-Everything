const DAY = 86_400_000;
const SEOUL = 9 * 3_600_000;
export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 날짜는 1970년부터 센 날수로 다룬다. */
export function firstDay() {
    return Math.floor(
        (Date.parse(process.env.APP_NOW ?? '2026-10-14T10:00:00+09:00') + SEOUL) / DAY
    );
}
export function weekday(day) {
    return new Date(day * DAY).getUTCDay();
}
export function label(day) {
    const date = new Date(day * DAY);
    return `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일(${WEEKDAYS[weekday(day)]})`;
}
export function monthOf(day) {
    return new Date(day * DAY).toISOString().slice(0, 7);
}
export function isoDay(day) {
    return new Date(day * DAY).toISOString().slice(0, 10);
}
