import { Refusal } from '../web/refusal.mjs';
import { isActor } from './actors.mjs';
import { stepOf } from './kinds.mjs';
import { inFinance, isApprover } from './people.mjs';
import { MAX_REJECTIONS } from './policy.mjs';

function reachedFinance(request) {
    return (
        ['approved', 'paid', 'settled'].includes(request.status) || stepOf(request) === 'finance'
    );
}
function decidedBefore(user, request) {
    return request.log.some(({ who, decision }) => decision && who === user.id);
}
export function sees(store, user, request) {
    if (request.owner === user.id) return true;
    if (request.status === 'draft') return false;
    if (user.role === 'chief' || user.role === 'auditor') return true;
    if (isActor(store, user, request) || decidedBefore(user, request)) return true;
    const owner = store.ownerOf(request);
    if (user.role === 'lead') return owner.team === user.team;
    if (user.role === 'head') return owner.division === user.division;
    if (user.role === 'finance') return reachedFinance(request);
    return false;
}
export function findSeen(store, user, id) {
    const request = store.request(id);
    if (!request || !sees(store, user, request)) throw new Refusal('볼 수 없는 신청입니다', 404);
    return request;
}

export function writes({ role }) {
    return role !== 'auditor';
}
/** 세 번 반려된 신청은 고칠 수 없다. */
export function isLocked({ status, rejections }) {
    return status === 'rejected' && rejections >= MAX_REJECTIONS;
}
export function edits(user, request) {
    if (request.owner !== user.id || isLocked(request)) return false;
    return ['draft', 'supplement', 'rejected'].includes(request.status);
}
export function withdraws(user, request) {
    return (
        request.owner === user.id && request.status === 'review' && request.approvals.length === 0
    );
}
/** 한 번이라도 제출한 신청은 기록이 남아야 해서 지우지 않는다. */
export function removes(user, request) {
    return request.owner === user.id && request.status === 'draft' && request.log.length === 0;
}
export function decides(store, user, request) {
    return request.status === 'review' && isActor(store, user, request);
}
export function resumes(store, user, request) {
    return request.status === 'held' && isActor(store, user, request);
}
export function prints({ status }) {
    return ['approved', 'paid', 'settled'].includes(status);
}
/** 지금 결재할 것. 급한 것이 먼저고 그다음은 먼저 제출한 것이다. */
export function inboxOf(store, user) {
    if (!isApprover(user)) return [];
    return store.requests
        .filter((one) => decides(store, user, one))
        .toSorted((a, b) => Number(b.urgent) - Number(a.urgent) || a.order - b.order);
}
/** 내 신청 가운데 고쳐서 다시 내야 하는 것. */
export function toFixOf(store, user) {
    return store.requests.filter((one) => one.status !== 'draft' && edits(user, one));
}
export function visibleTo(store, user) {
    return store.requests.filter((one) => one.owner !== user.id && sees(store, user, one));
}
export function seesOffice(user) {
    return inFinance(user) || user.role === 'auditor';
}
