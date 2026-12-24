import { weekday } from './clock.mjs';

const NAMES = ['일', '월', '화', '수', '목', '금', '토'];
/** 쉬는 요일. 일요일이 0이다. */
export const CLOSED = [5];

export const closedName = CLOSED.map((one) => `${NAMES[one]}요일`).join(', ');
export function isOpen(day) {
    return !CLOSED.includes(weekday(day));
}
export function nextOpen(day) {
    let next = day + 1;
    while (!isOpen(next)) next += 1;
    return next;
}
