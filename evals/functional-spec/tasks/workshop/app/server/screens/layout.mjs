import { may, ROLE } from '../access.mjs';
import { esc, script } from '../html.mjs';

function menuOf(shop, user) {
    const calls = shop.calls(user);
    const items = [
        ['/', '첫 화면'],
        ['/tools', '공구'],
        ['/benches', '작업대'],
        ['/quote', '재료 견적'],
        shop.flags.laser && ['/laser', '레이저 절단'],
        ['/classes', '강습'],
        ['/repairs', '수리'],
        ['/my', calls > 0 ? `내 공방 (${calls})` : '내 공방'],
        ['/help', '이용 안내'],
        ['/settings', '설정'],
        may(user, 'counter') && ['/staff/counter', '카운터'],
        may(user, 'repairs') && ['/staff/repairs', '수리 처리'],
        may(user, 'stock') && ['/staff/stock', '재고 관리'],
        may(user, 'notices') && ['/staff/notices', '공지 쓰기'],
        may(user, 'days') && ['/staff/days', '쉬는 날'],
    ];
    return items.filter(Boolean);
}
function header(shop, user, path) {
    const links = menuOf(shop, user).map(
        ([to, label]) => `<a href="${to}"${to === path ? ' aria-current="page"' : ''}>${label}</a>`
    );
    return `<header><button type="button" id="menu-button" aria-expanded="false" aria-controls="menu">메뉴</button>
<nav id="menu" aria-label="주 메뉴">${links.join(' ')}</nav>
<p>${esc(user.name)} · ${ROLE[user.role]}</p>
<form method="post" action="/logout"><button>나가기</button></form></header>`;
}
export function createLayout(shop) {
    return ({ page, notice, user, path }) => {
        const { title, body, scripts = [], bare = false } = page;
        return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · 동네 공방</title>
<link rel="stylesheet" href="/public/style.css"></head><body>
${user && !bare ? header(shop, user, path) : ''}
<main>${notice ? `<p role="status" class="said">${esc(notice)}</p>` : ''}${body}</main>
${['app', ...scripts].map((name) => script(name)).join('')}</body></html>`;
    };
}
