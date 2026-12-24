import { CLINIC } from '../config/clinic.mjs';
import { esc, link } from './html.mjs';

const MENUS = {
    patient: [
        ['/', '예약하기'],
        ['/visits', '내 예약'],
        ['/family', '가족'],
        ['/fees', '진료비 안내'],
        ['/notices', '알림'],
    ],
    desk: [
        ['/desk', '예약 현황'],
        ['/desk/book', '대리 예약'],
        ['/people', '환자 찾기'],
        ['/blocked', '예약 제한'],
        ['/closing', '하루 마감'],
    ],
    doctor: [
        ['/doctor', '내 진료'],
        ['/days-off', '휴진'],
    ],
    manager: [
        ['/stats', '통계'],
        ['/days-off', '휴진'],
        ['/closing', '하루 마감'],
    ],
};
const STYLE = `body{font-family:system-ui,sans-serif;max-width:60rem;margin:0 auto;padding:1rem;line-height:1.5}
nav a{margin-right:1rem}ul{padding-left:1.2rem}td,th{padding:.3rem .6rem;border-bottom:1px solid #ccc;text-align:left}
td form{display:inline-block;margin:0 .3rem 0 0}[role=status]{padding:.6rem;background:#eef4e8}dt{font-weight:600}`;

export function homeOf(user) {
    return MENUS[user.role][0][0];
}
/** `unread`는 아직 읽지 않은 알림의 수다. */
export function layout({ body, notice, user, unread = 0 }) {
    const links = user
        ? MENUS[user.role].map(([href, text]) =>
              link(href, href === '/notices' && unread > 0 ? `${text} (${unread})` : text)
          )
        : [];
    const header = user
        ? `<nav aria-label="주 메뉴">${links.join(' ')}</nav><p>${esc(user.name)}</p>
<form method="post" action="/logout"><button>나가기</button></form>`
        : '';
    const status = notice ? `<p role="status">${esc(notice)}</p>` : '';
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>${CLINIC.name}</title><style>${STYLE}</style></head>
<body><header>${header}</header><main>${status}${body}</main></body></html>`;
}
