import { daysBetween } from '../clock.mjs';
import { amountOf, KINDS } from './kinds.mjs';
import { MERGE_DAYS } from './policy.mjs';

/** 띄어쓰기와 대소문자만 다른 거래처는 같은 곳으로 본다. */
function vendorKey({ vendor = '' }) {
    return vendor.replaceAll(/\s/gu, '').toLowerCase();
}
function counts(request) {
    return KINDS[request.kind].merges && !['draft', 'rejected'].includes(request.status);
}
/** 같은 사람이 같은 거래처에 7일 안에 쓴 다른 신청. */
export function siblingsOf(store, request) {
    if (!KINDS[request.kind].merges) return [];
    return store.requests.filter(
        (one) =>
            one !== request &&
            one.owner === request.owner &&
            counts(one) &&
            vendorKey(one) === vendorKey(request) &&
            Math.abs(daysBetween(one.usedOn, request.usedOn)) <= MERGE_DAYS
    );
}
/** 결재선을 정할 때 쓰는 금액. 나눠 낸 신청은 합쳐서 본다. */
export function countedAmount(store, request) {
    return siblingsOf(store, request).reduce((sum, one) => sum + amountOf(one), request.amount);
}
/** 모으면 팀장 전결 금액을 넘는 묶음. 묶음의 첫 신청부터 날수를 센다. */
export function splitGroups(store) {
    const groups = new Map();
    const dated = store.requests
        .filter((one) => counts(one))
        .toSorted((a, b) => daysBetween(b.usedOn, a.usedOn));
    for (const request of dated) {
        const key = `${request.owner}/${vendorKey(request)}`;
        const known = groups.get(key) ?? [];
        const open = known.at(-1);
        if (open && daysBetween(open[0].usedOn, request.usedOn) <= MERGE_DAYS) open.push(request);
        else known.push([request]);
        groups.set(key, known);
    }
    return [...groups.values()]
        .flat()
        .map((requests) => ({
            requests,
            total: requests.reduce((sum, one) => sum + amountOf(one), 0),
        }))
        .filter(({ requests, total }) => requests.length > 1 && total > store.policy.leadLimit);
}
