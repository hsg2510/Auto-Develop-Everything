import { monthOf, today } from '../clock.mjs';
import { note } from '../store.mjs';
import { Refusal } from '../web/refusal.mjs';
import { isClosed } from './closing.mjs';
import { readReason } from './form.mjs';
import { dateOf } from './kinds.mjs';
import { inFinance } from './people.mjs';

/** 승인한 사람과 지급하는 사람을 나눈다. */
export function payBlock(user, request) {
    if (!inFinance(user) || request.status !== 'approved') return '지급할 수 없는 신청';
    if (request.owner === user.id) return '본인 신청';
    if (request.financeBy === user.id) return '본인이 승인한 신청';
}
export function payable(store, user) {
    return store.requests.filter((one) => payBlock(user, one) === undefined);
}
export function pay(store, user, request) {
    const block = payBlock(user, request);
    if (block) throw new Refusal(`지급할 수 없습니다: ${block}`);
    request.status = 'paid';
    request.paidOn = today;
    request.paidBy = user.id;
    note(store, request, user, '지급');
    store.events.emit('paid', { request, user });
}
export function cancelsPay(user, request) {
    return user.role === 'chief' && request.status === 'paid';
}
/** 지급 대기로 돌아간다. 승인은 그대로 남는다. */
export function cancelPay(store, user, request, { reason }) {
    if (!cancelsPay(user, request)) throw new Refusal('지급을 취소할 수 없는 신청입니다.');
    if (isClosed(store, monthOf(dateOf(request))))
        throw new Refusal('마감한 달의 지급은 취소할 수 없습니다.');
    const why = readReason(reason, '지급을 취소하는');
    request.status = 'approved';
    request.payCanceled = true;
    request.paidOn = undefined;
    note(store, request, user, '지급 취소', { why });
    store.events.emit('payCanceled', { request, user });
}
