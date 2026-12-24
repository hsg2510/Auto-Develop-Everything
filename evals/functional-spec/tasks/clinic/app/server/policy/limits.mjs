import { RULES } from '../config/clinic.mjs';
import { dayAt, MINUTE } from '../clock.mjs';

const DAY = 24 * 60 * MINUTE;

function inTime(visit, now) {
    return visit.start - now >= DAY;
}
/** 환자가 스스로 취소할 수 있는지. 접수대의 취소는 이 조건을 보지 않는다. */
export function canCancel(visit, now) {
    return visit.status === 'booked' && inTime(visit, now);
}
export function canMove(visit, now) {
    return canCancel(visit, now) && visit.moves < RULES.moves;
}
/** 접종은 맞는 날의 몸 상태를 봐야 하므로 날이 바뀌면 문진표를 다시 받는다. */
export function keepsAnswers(visit, start) {
    return visit.kind !== 'shot' || dayAt(visit.start) === dayAt(start);
}
export function missedCount(person) {
    return person.misses.length;
}
/** 오지 않은 일이 잦으면 온라인 예약을 막는다. */
export function isRestricted(person) {
    return missedCount(person) >= RULES.missedLimit;
}
