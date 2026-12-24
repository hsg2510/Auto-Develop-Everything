import { WEEKDAYS, weekday } from './clock.mjs';

/** 쉬는 요일. 일요일이 0이다. */
export const CLOSED = [5];

export const closedName = CLOSED.map((one) => `${WEEKDAYS[one]}요일`).join(', ');
export function isOpen(day) {
    return !CLOSED.includes(weekday(day));
}
export function nextOpen(day) {
    let next = day + 1;
    while (!isOpen(next)) next += 1;
    return next;
}
/** 며칠 뒤의 날짜. 쉬는 날이면 다음 여는 날로 민다. */
export function openDayAfter(day, days) {
    const target = day + days;
    return isOpen(target) ? target : nextOpen(target);
}
