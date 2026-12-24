import { monthLabel, monthOf } from '../clock.mjs';
import { note } from '../store.mjs';
import { Refusal } from '../web/refusal.mjs';
import { edits, isLocked, withdraws } from './access.mjs';
import { isClosed } from './closing.mjs';
import { dateOf, RECEIPT_OVER } from './kinds.mjs';
import { planLine } from './line.mjs';

const REASON_LENGTH = 10;

function checkReceipt({ kind, amount, receipt }) {
    if (kind === 'expense' && amount > RECEIPT_OVER && !receipt)
        throw new Refusal('30,000원을 넘는 지출은 영수증 번호를 적어야 제출할 수 있습니다.');
}
/** 결재선을 새로 정하고 첫 단계부터 시작한다. */
function start(store, user, request, what) {
    const plan = planLine(store, request);
    if (plan.over && request.overReason.length < REASON_LENGTH)
        throw new Refusal('이번 달 예산을 넘습니다. 예산 초과 사유를 10자 이상 적으세요.');
    Object.assign(request, plan, { status: 'review', at: 0, approvals: [] });
    request.granted = undefined;
    request.financeBy = undefined;
    request.order ??= store.next();
    note(store, request, user, what);
    store.events.emit('asked', { request, user });
}
/** 보완 요청을 받은 자리로 돌아간다. 금액을 올렸으면 처음부터 다시 결재받는다. */
function resupply(store, user, request) {
    if (request.amount > request.askedAmount)
        return start(store, user, request, '금액을 올려 처음부터 다시 제출');
    request.status = 'review';
    note(store, request, user, '보완해서 제출');
    store.events.emit('asked', { request, user });
}
export function submit(store, user, request) {
    if (request.owner === user.id && isLocked(request))
        throw new Refusal('세 번 반려된 신청은 다시 제출할 수 없습니다.');
    if (!edits(user, request)) throw new Refusal('제출할 수 없는 신청입니다.');
    checkReceipt(request);
    if (request.status === 'supplement') return resupply(store, user, request);
    const month = monthOf(dateOf(request));
    if (isClosed(store, month))
        throw new Refusal(`${monthLabel(month)}은 마감되어 제출할 수 없습니다.`);
    request.order = undefined;
    start(store, user, request, request.status === 'rejected' ? '다시 제출' : '제출');
}
export function withdraw(store, user, request) {
    if (!withdraws(user, request))
        throw new Refusal('이미 결재가 시작되었거나 거둘 수 없는 신청입니다.');
    request.status = 'draft';
    note(store, request, user, '거두기');
    store.events.emit('withdrawn', { request, user });
}
