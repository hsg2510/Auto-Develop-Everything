import { label } from './clock.mjs';
import { button, esc } from './html.mjs';
import { MENUS } from './menus.mjs';

export function createLayout({ store, notices }) {
    const link =
        (user) =>
        ([path, name]) => {
            const count = path === '/my/notices' ? notices.unread(user) : 0;
            return `<a href="${path}">${name}${count > 0 ? ` (${count})` : ''}</a>`;
        };
    return ({ body, notice, user }) => {
        const top = user
            ? `<nav aria-label="주 메뉴">${MENUS[user.role].map(link(user)).join(' ')}</nav><p>${esc(user.name)} · 오늘은 ${label(store.today)}</p>${button('/logout', '나가기')}`
            : '';
        const status = notice ? `<p role="status">${esc(notice)}</p>` : '';
        return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>마을 도서관</title></head><body><header>${top}</header><main>${status}${body}</main><footer><a href="/about">이용 안내</a></footer><script src="/script.js"></script></body></html>`;
    };
}
