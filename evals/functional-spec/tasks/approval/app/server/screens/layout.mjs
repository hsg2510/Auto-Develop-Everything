import { today } from '../clock.mjs';
import { inboxOf, seesOffice, toFixOf, writes } from '../domain/access.mjs';
import { unreadOf } from '../domain/notices.mjs';
import { payable } from '../domain/payment.mjs';
import { inFinance, isApprover, ROLES, takesDeputy } from '../domain/people.mjs';
import { esc } from '../web/html.mjs';
import { Refusal } from '../web/refusal.mjs';

/** 감사가 할 수 있는 조작. 나머지는 보기만 한다. */
const AUDITOR_MAY = /^\/(?:login|logout|me|notices(?:\/.*)?)$/u;

export function allow(user, method, pathname) {
    if (user.role === 'auditor' && method === 'POST' && !AUDITOR_MAY.test(pathname))
        throw new Refusal('감사는 볼 수만 있습니다.', 403);
}
export function only(ok) {
    if (!ok) throw new Refusal('볼 수 없는 화면입니다', 403);
}
export function teamTitle({ role }) {
    if (role === 'lead') return '팀 신청';
    return role === 'head' ? '본부 신청' : '전체 신청';
}
function menuOf(store, user) {
    const fix = toFixOf(store, user).length;
    const chief = user.role === 'chief';
    const items = [
        [writes(user), '/', fix > 0 ? `내 신청 (고칠 것 ${fix})` : '내 신청'],
        [isApprover(user), '/inbox', `결재할 것 ${inboxOf(store, user).length}건`],
        [inFinance(user), '/payments', `지급할 것 ${payable(store, user).length}건`],
        [user.role !== 'staff', '/team', teamTitle(user)],
        [takesDeputy(user), '/absences', '부재와 대리'],
        [user.role !== 'staff', '/budgets', '예산'],
        [user.role !== 'staff' && user.role !== 'lead', '/summary', '월별 현황'],
        [seesOffice(user), '/splits', '나눠 낸 신청'],
        [chief, '/closing', '월 마감'],
        [chief || user.role === 'auditor', '/audit', '감사 이력'],
        [true, '/people', '오늘의 결재자'],
        [true, '/policy', '결재 기준'],
        [true, '/notices', `알림 ${unreadOf(store, user)}`],
        [true, '/me', '내 정보'],
    ];
    return items
        .filter(([shown]) => shown)
        .map(([, to, label]) => `<a href="${to}">${label}</a>`)
        .join('\n');
}
export function layout(store, { body, notice, user }) {
    const top = user
        ? `<header><nav aria-label="주 메뉴">${menuOf(store, user)}</nav>
<p>${esc(user.name)} · ${esc(user.team)} ${ROLES[user.role]} · 오늘 ${today}</p>
<form method="post" action="/logout"><button>나가기</button></form></header>`
        : '';
    const title = /<h1>(.*?)<\/h1>/u.exec(body)?.[1] ?? '';
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>${title} · 지출 결재</title>
<link rel="stylesheet" href="/style.css"><script type="module" src="/form.js"></script></head>
<body>${top}<main>${notice ? `<p role="status">${esc(notice)}</p>` : ''}${body}</main></body></html>`;
}
