import {
    decides,
    edits,
    findSeen,
    isLocked,
    prints,
    removes,
    resumes,
    sees,
    withdraws,
} from '../domain/access.mjs';
import { actorsOf } from '../domain/actors.mjs';
import { approve, askMore, hold, reject, resume } from '../domain/decision.mjs';
import { copyRequest, removeDraft } from '../domain/draft.mjs';
import { submit, withdraw } from '../domain/flow.mjs';
import { amountOf, isOpen, KINDS, PLACES, statusLabel, stepOf, STEPS } from '../domain/kinds.mjs';
import { cancelPay, cancelsPay, pay, payBlock } from '../domain/payment.mjs';
import { siblingsOf } from '../domain/split.mjs';
import { action, esc, facts, hidden, input, won } from '../web/html.mjs';
import { Refusal } from '../web/refusal.mjs';
import { requestLink } from './lists.mjs';

function about(store, request) {
    const { kind, startOn, endOn, days, granted } = request;
    return facts([
        ['종류', KINDS[kind].label],
        ['신청한 사람', esc(store.ownerOf(request).name)],
        ['신청 금액', won(request.amount)],
        ['인정 금액', granted === undefined ? undefined : won(granted)],
        ['거래처', esc(request.vendor)],
        ['쓴 날', request.usedOn],
        ['분류', request.category],
        ['영수증 번호', esc(request.receipt)],
        ['카드', request.cardNo && `뒤 네 자리 ${request.cardNo}`],
        ['가는 곳', PLACES[request.place]],
        ['기간', startOn && `${startOn}부터 ${endOn}까지 ${days}일`],
        ['설명', esc(request.memo)],
        ['예산 초과 사유', esc(request.overReason)],
        ['급함', request.urgent ? '급한 신청' : undefined],
        ['상태', statusLabel(request)],
        ['지급한 날', request.paidOn],
    ]);
}
function lineOf(store, request) {
    if (request.status === 'draft') return '<p>제출하면 결재선이 정해집니다.</p>';
    const now = actorsOf(store, request)
        .people.map(({ name }) => esc(name))
        .join(', ');
    const items = request.line.map((step, at) => {
        const done = request.approvals.find((one) => one.step === step);
        if (done) return `${STEPS[step]}: ${esc(store.person(done.who).name)} 승인`;
        return `${STEPS[step]}: ${isOpen(request) && at === request.at ? `차례 (${now})` : '아직'}`;
    });
    return `<ol aria-label="결재선">${items.map((one) => `<li>${one}</li>`).join('')}</ol>`;
}
/** 결재하는 쪽에만 보인다. */
function warnings(store, request) {
    const parts = [];
    if (request.over) parts.push('<p>이 달의 팀 예산을 넘는 신청입니다.</p>');
    if (request.counted > request.amount) {
        const others = siblingsOf(store, request).map((one) => `<li>${requestLink(one)}</li>`);
        parts.push(
            `<p>같은 거래처의 신청을 합치면 ${won(request.counted)}입니다.</p><ul>${others.join('')}</ul>`
        );
    }
    return parts.join('');
}
function decisionForms(request) {
    const to = (name) => `/requests/${request.id}/${name}`;
    const version = hidden('version', request.version);
    const why = (label) => version + input(label, 'reason');
    const grant =
        stepOf(request) === 'finance'
            ? input('인정 금액', 'amount', request.amount, 'inputmode="numeric"') +
              input('금액을 줄이는 이유', 'grantReason')
            : '';
    return `<h2>결재</h2>${action(to('approve'), '승인', { fields: version + grant })}
${action(to('reject'), '반려', { fields: why('반려 이유') })}
${action(to('ask'), '보완 요청', { fields: why('보완할 내용') })}
${action(to('hold'), '보류', { fields: why('보류 이유') })}
<p>보류하면 신청한 사람에게 알림이 갑니다.</p>`;
}
function actions(store, user, request) {
    const { id, status } = request;
    const own = request.owner === user.id;
    const to = (name) => `/requests/${id}/${name}`;
    const parts = [
        edits(user, request) &&
            `<p><a href="${to('edit')}">고치기</a></p>` +
                action(to('submit'), status === 'draft' ? '제출' : '다시 제출'),
        own && isLocked(request) && '<p>세 번 반려되어 더 제출할 수 없습니다. 새로 작성하세요.</p>',
        withdraws(user, request) && action(to('withdraw'), '거두기'),
        removes(user, request) && action(to('remove'), '삭제', { ask: '이 신청을 지울까요?' }),
        own && action(to('copy'), '복사해서 새로 쓰기'),
        decides(store, user, request) && decisionForms(request),
        resumes(store, user, request) && action(to('resume'), '보류 풀기'),
        payBlock(user, request) === undefined &&
            action(to('pay'), '지급', { ask: `${won(amountOf(request))}을 지급할까요?` }),
        cancelsPay(user, request) &&
            action(to('cancel-pay'), '지급 취소', { fields: input('취소 이유', 'reason') }),
        prints(request) && `<p><a href="${to('print')}">인쇄용으로 보기</a></p>`,
    ];
    return parts.filter(Boolean).join('');
}
function detailPage(store, user, request) {
    const log = request.log.map(({ on, who, what, why }) => {
        const reason = why ? ` · ${esc(why)}` : '';
        return `<li>${on} · ${esc(store.person(who).name)} · ${esc(what)}${reason}</li>`;
    });
    return `<h1>${esc(request.title)}</h1>${about(store, request)}
${request.owner === user.id ? '' : warnings(store, request)}<h2>결재선</h2>${lineOf(store, request)}
${actions(store, user, request)}<h2>처리 기록</h2><ol aria-label="처리 기록">${log.join('')}</ol>`;
}
function printPage(store, request) {
    if (!prints(request)) throw new Refusal('승인이 끝난 신청만 인쇄할 수 있습니다', 403);
    const signs = request.approvals.map(
        ({ step, who }) => `<li>${STEPS[step]} ${esc(store.person(who).name)}</li>`
    );
    return `<h1>지출 결의서 ${request.id}호</h1><h2>${esc(request.title)}</h2>
${about(store, request)}<h2>결재한 사람</h2><ul>${signs.join('')}</ul>`;
}

export function detailRoutes(store) {
    /** 신청 하나를 바꾸고 볼 수 있으면 그 신청으로 돌아간다. */
    const change = (name, message, work, otherwise = '/inbox') => [
        'POST',
        `/requests/:id/${name}`,
        ({ params, user, form, say, go }) => {
            const request = findSeen(store, user, params.id);
            work(store, user, request, form);
            say(message);
            const stays = store.request(request.id) && sees(store, user, request);
            go(stays ? `/requests/${request.id}` : otherwise);
        },
    ];
    return [
        [
            'GET',
            '/requests/:id',
            ({ user, params }) => {
                const request = findSeen(store, user, params.id);
                if (user.role === 'auditor') store.record(user, '열람', { request });
                return detailPage(store, user, request);
            },
        ],
        [
            'GET',
            '/requests/:id/print',
            ({ user, params }) => printPage(store, findSeen(store, user, params.id)),
        ],
        change('submit', '제출했습니다.', submit),
        change('withdraw', '거두었습니다.', withdraw),
        change('remove', '삭제했습니다.', removeDraft, '/'),
        change('approve', '승인했습니다.', approve),
        change('reject', '반려했습니다.', reject),
        change('ask', '보완을 요청했습니다.', askMore),
        change('hold', '보류했습니다.', hold),
        change('resume', '보류를 풀었습니다.', resume),
        change('pay', '지급했습니다.', pay),
        change('cancel-pay', '지급을 취소했습니다.', cancelPay),
        [
            'POST',
            '/requests/:id/copy',
            ({ user, params, say, go }) => {
                const { id } = copyRequest(store, user, findSeen(store, user, params.id));
                say('복사했습니다.');
                go(`/requests/${id}`);
            },
        ],
    ];
}
