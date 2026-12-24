import { CATEGORIES, REJECTIONS, ROLE, STATUS } from './rules.mjs';
import { esc, won } from './web.mjs';

export function createLayout(desk) {
    return ({ body, notice, user }) => {
        const count = user ? desk.waiting(user).length : 0;
        const menu = user
            ? `<nav aria-label="주 메뉴"><a href="/">내 신청</a>
${user.role === 'staff' ? '' : `<a href="/inbox">결재할 것 ${count}건</a> <a href="/team">${user.role === 'lead' ? '팀 신청' : '전체 신청'}</a>`}
${user.role === 'lead' ? '<a href="/settings">설정</a>' : ''}</nav>
<p>${esc(user.name)} · ${esc(user.team)} ${ROLE[user.role]}</p>
<form method="post" action="/logout"><button>나가기</button></form>`
            : '';
        return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>지출 결재</title>
<body><header>${menu}</header><main>${notice ? `<p role="status">${esc(notice)}</p>` : ''}${body}</main></body></html>`;
    };
}
export function loginPage(people) {
    return `<h1>누구로 들어갈까요?</h1>${people
        .map(
            ({ id, name, team, role }) =>
                `<form method="post" action="/login"><input type="hidden" name="id" value="${id}"><button>${name} (${team} ${ROLE[role]})</button></form>`
        )
        .join('')}`;
}
function rows(desk, requests) {
    if (requests.length === 0) return '<p>신청이 없습니다.</p>';
    return `<table><thead><tr><th>제목</th><th>신청한 사람</th><th>금액</th><th>상태</th></tr></thead><tbody>${requests
        .map(
            (one) =>
                `<tr><td><a href="/requests/${one.id}">${esc(one.title)}</a></td><td>${desk.person(one.owner).name}</td><td>${won(one.amount)}</td><td>${STATUS[one.status]}</td></tr>`
        )
        .join('')}</tbody></table>`;
}
export function listPage(desk, title, requests, { status, action = '' } = {}) {
    const options = Object.entries(STATUS).map(
        ([key, label]) =>
            `<option value="${key}"${key === status ? ' selected' : ''}>${label}</option>`
    );
    const shown = status ? requests.filter((one) => one.status === status) : requests;
    return `<h1>${title}</h1>${action}<form><label>상태 <select name="status"><option value="">모든 상태</option>${options.join('')}</select></label><button>보기</button></form>${rows(desk, shown)}`;
}
export function inboxPage(desk, requests) {
    return `<h1>결재할 것</h1>${rows(desk, requests)}`;
}
export function formPage(request) {
    const { title = '', amount = '', category = '', memo = '' } = request ?? {};
    const options = CATEGORIES.map(
        (one) => `<option${one === category ? ' selected' : ''}>${one}</option>`
    );
    return `<h1>${request ? '신청 고치기' : '새 신청'}</h1>
<form method="post" action="${request ? `/requests/${request.id}/edit` : '/requests'}">
<p><label>제목 <input name="title" value="${esc(title)}"></label></p>
<p><label>금액 <input name="amount" inputmode="numeric" value="${amount}"></label></p>
<p><label>분류 <select name="category"><option value="">고르세요</option>${options.join('')}</select></label></p>
<p><label>설명 <textarea name="memo">${esc(memo)}</textarea></label></p>
<button>저장</button></form>`;
}
function act(request, name, label) {
    return `<form method="post" action="/requests/${request.id}/${name}"><button>${label}</button></form>`;
}
export function detailPage(desk, user, request) {
    const own = request.owner === user.id;
    const spent = own && request.status === 'rejected' && request.rejections >= REJECTIONS;
    const parts = [
        desk.edits(user, request) &&
            `<p><a href="/requests/${request.id}/edit">고치기</a></p>` +
                act(request, 'submit', request.status === 'rejected' ? '다시 제출' : '제출'),
        spent && '<p>세 번 반려되어 더 제출할 수 없습니다. 새로 작성하세요.</p>',
        desk.withdraws(user, request) && act(request, 'withdraw', '거두기'),
        desk.removes(user, request) && act(request, 'remove', '삭제'),
        own && act(request, 'copy', '복사해서 새로 쓰기'),
        desk.decides(user, request) &&
            act(request, 'approve', '승인') +
                `<form method="post" action="/requests/${request.id}/reject"><label>반려 이유 <input name="reason"></label><button>반려</button></form>`,
        desk.pays(user, request) && act(request, 'pay', '지급 처리'),
    ];
    return `<h1>${esc(request.title)}</h1><dl><dt>신청한 사람</dt><dd>${desk.person(request.owner).name}</dd><dt>금액</dt><dd>${won(request.amount)}</dd><dt>분류</dt><dd>${request.category}</dd><dt>설명</dt><dd>${esc(request.memo) || '없음'}</dd><dt>상태</dt><dd>${STATUS[request.status]}</dd></dl>
${parts.filter(Boolean).join('')}<h2>처리 기록</h2><ol>${request.log
        .map(({ who, what, why }) => `<li>${esc(who)} · ${what}${why ? ` · ${esc(why)}` : ''}</li>`)
        .join('')}</ol>`;
}
export function settingsPage(user) {
    return `<h1>설정</h1><p>${user.away ? '자리를 비운 상태입니다. 재무가 대신 결재합니다.' : '자리에 있습니다.'}</p><form method="post" action="/settings"><input type="hidden" name="away" value="${user.away ? '' : 'on'}"><button>${user.away ? '돌아왔습니다' : '자리 비우기'}</button></form>`;
}
