import { note } from '../store.mjs';
import { Refusal } from '../web/refusal.mjs';
import { decides, resumes } from './access.mjs';
import { actorsOf, isActor } from './actors.mjs';
import { parseAmount, readReason } from './form.mjs';
import { KINDS, stepOf } from './kinds.mjs';

/** 결재할 수 있는지 본다. 까닭이 여럿이면 먼저 걸리는 것을 알린다. */
function guard(store, user, request, { version }) {
    if (request.owner === user.id) throw new Refusal('자기 신청은 결재할 수 없습니다.');
    if (request.status === 'held') throw new Refusal('보류를 먼저 푸세요.');
    if (!decides(store, user, request)) throw new Refusal('결재할 수 없는 신청입니다.');
    if (String(request.version) !== version)
        throw new Refusal('그사이 신청이 바뀌었습니다. 내용을 다시 확인하세요.');
    return actorsOf(store, request).instead;
}
/** 재무는 신청한 금액보다 적게 인정할 수 있다. */
function grant(request, form) {
    const amount = form.amount === undefined ? request.amount : parseAmount(form.amount);
    if (!(amount >= 1000 && amount <= request.amount))
        throw new Refusal('인정 금액은 1,000원부터 신청 금액까지 적으세요.');
    if (amount === request.amount) return '';
    const reason = readReason(form.grantReason, '금액을 줄이는');
    request.granted = amount;
    return `${amount.toLocaleString('ko')}원 인정 · ${reason}`;
}
/** 앞 단계를 결재한 사람이 다음 단계도 맡으면 이어서 넘긴다. 재무 검토는 건너뛰지 않는다. */
function passOn(store, user, request) {
    if (stepOf(request) !== 'head' || !isActor(store, user, request)) return;
    const { instead } = actorsOf(store, request);
    note(store, request, user, '이어서 승인', { instead, decision: true });
    request.approvals.push({ step: 'head', who: user.id });
    request.at += 1;
}
function finish(store, user, request) {
    request.status = KINDS[request.kind].pays ? 'approved' : 'settled';
    store.events.emit('finished', { request, user });
}
export function approve(store, user, request, form) {
    const instead = guard(store, user, request, form);
    const step = stepOf(request);
    const why = step === 'finance' ? grant(request, form) : '';
    if (step === 'finance') request.financeBy = user.id;
    note(store, request, user, '승인', { why, instead, decision: true });
    request.approvals.push({ step, who: user.id });
    request.at += 1;
    passOn(store, user, request);
    if (request.at >= request.line.length) return finish(store, user, request);
    store.events.emit('asked', { request, user });
}
export function reject(store, user, request, form) {
    const instead = guard(store, user, request, form);
    const why = readReason(form.reason, '반려하는');
    request.status = 'rejected';
    request.rejections += 1;
    note(store, request, user, '반려', { why, instead, decision: true });
    store.events.emit('rejected', { request, user });
}
export function askMore(store, user, request, form) {
    const instead = guard(store, user, request, form);
    const why = readReason(form.reason, '보완을 요청하는');
    request.status = 'supplement';
    request.askedAmount = request.amount;
    note(store, request, user, '보완 요청', { why, instead, decision: true });
    store.events.emit('supplement', { request, user });
}
export function hold(store, user, request, form) {
    const instead = guard(store, user, request, form);
    const why = readReason(form.reason, '보류하는');
    request.status = 'held';
    note(store, request, user, '보류', { why, instead, decision: true });
    store.events.emit('held', { request, user });
}
/** 보류한 사람이 아니어도 그 단계를 맡은 사람이면 푼다. */
export function resume(store, user, request) {
    if (!resumes(store, user, request)) throw new Refusal('보류를 풀 수 없는 신청입니다.');
    request.status = 'review';
    note(store, request, user, '보류 풀기', { decision: true });
}
