import { Refusal } from '../web/refusal.mjs';
import { edits, removes, writes } from './access.mjs';
import { readForm } from './form.mjs';
import { KINDS } from './kinds.mjs';

export function createDraft(store, user, kind, form) {
    if (!writes(user)) throw new Refusal('감사는 신청을 쓸 수 없습니다.', 403);
    if (!Object.hasOwn(KINDS, kind ?? '')) throw new Refusal('신청 종류를 고르세요.');
    const request = {
        id: store.next(),
        kind,
        owner: user.id,
        ...readForm(kind, form),
        status: 'draft',
        line: [],
        at: 0,
        approvals: [],
        rejections: 0,
        version: 1,
        log: [],
    };
    store.requests.unshift(request);
    return request;
}
export function editRequest(user, request, form) {
    if (!edits(user, request)) throw new Refusal('고칠 수 없는 신청입니다.', 403);
    Object.assign(request, readForm(request.kind, form));
    request.version += 1;
}
export function removeDraft(store, user, request) {
    if (!removes(user, request)) throw new Refusal('지울 수 없는 신청입니다.');
    store.requests = store.requests.filter((one) => one !== request);
}
/** 내용만 옮긴다. 신청마다 새로 있어야 하는 것은 비운다. */
export function copyRequest(store, user, request) {
    if (request.owner !== user.id) throw new Refusal('복사할 수 없는 신청입니다.');
    return createDraft(store, user, request.kind, {
        ...request,
        title: `${request.title.slice(0, 35)} (복사)`,
        amount: String(request.amount),
        base: String(request.base),
        receipt: '',
        overReason: '',
        urgent: '',
    });
}
