import { inboxOf, visibleTo } from '../domain/access.mjs';
import { actorsOf, isActor } from '../domain/actors.mjs';
import { BULK_MAX, bulkApprove, bulkBlock, bulkPay } from '../domain/bulk.mjs';
import { KINDS, amountOf, statusLabel } from '../domain/kinds.mjs';
import { payBlock } from '../domain/payment.mjs';
import { inFinance, isApprover } from '../domain/people.mjs';
import { esc, table, won } from '../web/html.mjs';
import { only } from './layout.mjs';
import { requestLink, requestTable } from './lists.mjs';

/** 묶어서 처리할 수 있으면 고르는 칸을, 아니면 그 까닭을 보인다. */
export function picker(request, block) {
    if (block) return `하나씩: ${block}`;
    return `<input type="checkbox" name="ids" value="${request.id}" aria-label="${esc(request.title)} 고르기">`;
}
export function doneText(what, { done, skipped }) {
    const rest = skipped > 0 ? ` ${skipped}건은 건너뛰었습니다.` : '';
    return `${done}건을 ${what}했습니다.${rest}`;
}
function rowOf(store, request) {
    const { instead } = actorsOf(store, request);
    return [
        picker(request, bulkBlock(store, request)),
        requestLink(request),
        KINDS[request.kind].label,
        esc(store.ownerOf(request).name),
        won(request.amount),
        statusLabel(request),
        instead ? `${esc(instead.name)} 대신` : '',
    ];
}
function inboxPage(store, user) {
    const waiting = inboxOf(store, user);
    const held = visibleTo(store, user).filter(
        (one) => one.status === 'held' && isActor(store, user, one)
    );
    const heads = ['고르기', '제목', '종류', '신청한 사람', '금액', '상태', '대리'];
    const rows = waiting.map((one) => rowOf(store, one));
    const button = waiting.some((one) => !bulkBlock(store, one))
        ? `<button>고른 신청 승인</button> 한 번에 ${BULK_MAX}건까지`
        : '';
    return `<h1>결재할 것</h1>
<form method="post" action="/inbox/approve">${table(`${waiting.length}건`, heads, rows, '결재할 신청이 없습니다.')}${button}</form>
<h2>보류한 것</h2>${requestTable(store, `${held.length}건`, held, '보류한 신청이 없습니다.')}`;
}

export function inboxRoutes(store) {
    return [
        [
            'GET',
            '/inbox',
            ({ user }) => {
                only(isApprover(user));
                return inboxPage(store, user);
            },
        ],
        [
            'POST',
            '/inbox/approve',
            ({ user, list, say, go }) => {
                only(isApprover(user));
                say(doneText('승인', bulkApprove(store, user, list('ids'))));
                go('/inbox');
            },
        ],
    ];
}

function common(store, request) {
    return [
        requestLink(request),
        KINDS[request.kind].label,
        esc(store.ownerOf(request).name),
        won(amountOf(request)),
    ];
}
function paymentsPage(store, user) {
    const waiting = store.requests.filter(({ status }) => status === 'approved');
    const paid = store.requests
        .filter(({ status }) => status === 'paid')
        .toSorted((a, b) => Date.parse(b.paidOn) - Date.parse(a.paidOn));
    const total = waiting.reduce((sum, one) => sum + amountOf(one), 0);
    const waitingRows = waiting.map((one) => [
        picker(one, payBlock(user, one) ?? (one.payCanceled ? '다시 지급' : undefined)),
        ...common(store, one),
    ]);
    const paidRows = paid.map((one) => [
        ...common(store, one),
        one.paidOn,
        esc(store.person(one.paidBy).name),
    ]);
    const heads = ['제목', '종류', '신청한 사람', '금액'];
    return `<h1>지급</h1>
<form method="post" action="/payments/pay" data-ask="고른 신청을 지급할까요?">
${table(`지급 대기 ${waiting.length}건, 모두 ${won(total)}`, ['고르기', ...heads], waitingRows, '지급할 신청이 없습니다.')}
<button>고른 신청 지급</button></form>
<h2>지급한 것</h2>
<p>지급 취소는 재무 책임자가 신청 화면에서 합니다. 지급한 사람은 스스로 취소할 수 없습니다.</p>
${table(`${paid.length}건`, [...heads, '지급한 날', '지급한 사람'], paidRows)}`;
}

export function paymentRoutes(store) {
    return [
        [
            'GET',
            '/payments',
            ({ user }) => {
                only(inFinance(user));
                return paymentsPage(store, user);
            },
        ],
        [
            'POST',
            '/payments/pay',
            ({ user, list, say, go }) => {
                only(inFinance(user));
                say(doneText('지급', bulkPay(store, user, list('ids'))));
                go('/payments');
            },
        ],
    ];
}
