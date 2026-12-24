import { monthLabel, monthOf, moveMonth, today } from '../clock.mjs';
import { Refusal } from '../web/refusal.mjs';
import { readReason } from './form.mjs';
import { dateOf } from './kinds.mjs';

export function isClosed(store, month) {
    return month <= store.closedThrough;
}
/** 지급을 기다리는 신청이 남은 달은 마감하지 않는다. */
export function unpaidIn(store, month) {
    return store.requests.filter(
        (one) => one.status === 'approved' && monthOf(dateOf(one)) === month
    );
}
function onlyChief(user) {
    if (user.role !== 'chief') throw new Refusal('재무 책임자만 마감할 수 있습니다.', 403);
}
export function closeMonth(store, user, month) {
    onlyChief(user);
    if (month !== moveMonth(store.closedThrough, 1))
        throw new Refusal('앞 달부터 차례로 마감하세요.');
    if (month >= monthOf(today)) throw new Refusal('끝나지 않은 달은 마감할 수 없습니다.');
    const unpaid = unpaidIn(store, month).length;
    if (unpaid > 0)
        throw new Refusal(`지급을 기다리는 신청이 ${unpaid}건 있어 마감할 수 없습니다.`);
    store.closedThrough = month;
    store.record(user, '월 마감', { why: monthLabel(month) });
    store.events.emit('closed', { month, user });
}
export function reopenMonth(store, user, month, why) {
    onlyChief(user);
    if (month !== store.closedThrough)
        throw new Refusal('마지막으로 마감한 달만 다시 열 수 있습니다.');
    const reason = readReason(why, '다시 여는');
    store.closedThrough = moveMonth(month, -1);
    store.record(user, '마감 풀기', { why: `${monthLabel(month)} · ${reason}` });
}
