const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(value) {
    return String(value).replaceAll(/[&<>"']/gu, (sign) => entities[sign]);
}
export function won(value) {
    return `${value.toLocaleString('ko')}원`;
}
export function dots(value) {
    return `${value.toLocaleString('ko')}점`;
}

export function hidden(name, value) {
    return `<input type="hidden" name="${name}" value="${esc(value)}">`;
}
/** 버튼 하나로 끝나는 일 */
export function action(to, label, fields = '') {
    return `<form method="post" action="${to}">${fields}<button>${label}</button></form>`;
}
export function field(label, name, value, more = '') {
    return `<p><label>${label} <input name="${name}" value="${esc(value)}"${more ? ` ${more}` : ''}></label></p>`;
}
export function checkbox(label, name, isOn, value = 'on') {
    return `<p><label><input type="checkbox" name="${name}" value="${value}"${isOn ? ' checked' : ''}> ${label}</label></p>`;
}
/** `options`는 [값, 이름]의 배열이다. */
export function select(label, name, options, chosen = '') {
    const items = options.map(
        ([value, text]) =>
            `<option value="${esc(value)}"${String(value) === String(chosen) ? ' selected' : ''}>${esc(text)}</option>`
    );
    return `<p><label>${label} <select name="${name}">${items.join('')}</select></label></p>`;
}
export function table(caption, heads, rows) {
    const head = heads.map((text) => `<th scope="col">${text}</th>`).join('');
    const body = rows
        .map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
        .join('');
    return `<table><caption>${caption}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}
export function list(items) {
    return `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
}

const MENUS = {
    customer: [
        ['/', '책 고르기'],
        ['/cart', '장바구니'],
        ['/orders', '내 주문'],
        ['/gifts', '받은 선물'],
        ['/coupons', '쿠폰함'],
        ['/points', '포인트와 등급'],
        ['/alerts', '알림'],
    ],
    keeper: [
        ['/', '책 고르기'],
        ['/desk/orders', '배송 관리'],
        ['/desk/returns', '반품 관리'],
        ['/desk/books', '책 관리'],
        ['/desk/sales', '매출'],
        ['/desk/settlement', '출판사 정산'],
        ['/desk/settings', '배송비 설정'],
        ['/desk/closing', '영업일 마감'],
    ],
    packer: [
        ['/', '책 고르기'],
        ['/desk/orders', '배송 관리'],
    ],
};
const STYLE =
    'body{font-family:sans-serif;max-width:60rem;margin:1rem auto;padding:0 1rem}nav a{margin-right:.75rem}form{display:inline-block;margin:.25rem 0}td,th{padding:.25rem .75rem;text-align:left}dt{float:left;clear:left;width:9rem}caption{text-align:left;font-weight:bold}[role=status]{border:1px solid;padding:.5rem}';

/** `about`은 이름 아래에 보일 한 줄, `unread`는 읽지 않은 알림 수이다. */
export function layout({ body, notice, user, about, unread, today }) {
    const links = (MENUS[user?.role] ?? []).map(([to, label]) => {
        const count = to === '/alerts' && unread > 0 ? ` (${unread})` : '';
        return `<a href="${to}">${label}${count}</a>`;
    });
    const menu = user
        ? `<nav aria-label="주 메뉴">${links.join('')}</nav><p>${user.name} · ${about}</p>${action('/logout', '나가기')}`
        : '';
    const status = notice ? `<p role="status">${esc(notice)}</p>` : '';
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>골목 책방</title><style>${STYLE}</style></head><body><header>${menu}</header><main>${status}${body}</main><footer><p>영업일 ${today} · <a href="/help">이용 안내</a></p></footer></body></html>`;
}
