import { Refusal } from '../web/refusal.mjs';
import { actorsOf } from './actors.mjs';
import { approve } from './decision.mjs';
import { pay, payBlock } from './payment.mjs';

export const BULK_MAX = 5;

/** 하나씩 열어 봐야 하는 신청이면 그 까닭. */
export function bulkBlock(store, request) {
    if (actorsOf(store, request).instead) return '대리 결재';
    if (request.over) return '예산 초과';
    if (request.counted > request.amount) return '합산 신청';
}
function chosen(store, ids) {
    if (ids.length === 0) throw new Refusal('고른 신청이 없습니다.');
    if (ids.length > BULK_MAX) throw new Refusal(`한 번에 ${BULK_MAX}건까지 고를 수 있습니다.`);
    return ids.map((id) => store.request(id)).filter(Boolean);
}
/** 할 수 있는 것만 하고 나머지는 건너뛴다. */
function each(requests, work) {
    let done = 0;
    for (const request of requests) {
        try {
            work(request);
            done += 1;
        } catch (error) {
            if (!(error instanceof Refusal)) throw error;
        }
    }
    return { done, skipped: requests.length - done };
}
export function bulkApprove(store, user, ids) {
    return each(chosen(store, ids), (request) => {
        const block = bulkBlock(store, request);
        if (block) throw new Refusal(block);
        approve(store, user, request, { version: String(request.version) });
    });
}
export function bulkPay(store, user, ids) {
    return each(chosen(store, ids), (request) => {
        const block = payBlock(user, request) ?? (request.payCanceled && '다시 지급');
        if (block) throw new Refusal(block);
        pay(store, user, request);
    });
}
