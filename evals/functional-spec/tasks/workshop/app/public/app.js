import { byId, remember, remembered } from './kit.js';

document.documentElement.classList.toggle('large', remembered('large', false));

const menuButton = byId('menu-button');
menuButton?.addEventListener('click', () => {
    const open = byId('menu').classList.toggle('open');
    menuButton.setAttribute('aria-expanded', String(open));
});
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !byId('menu')?.classList.contains('open')) return;
    menuButton.click();
    menuButton.focus();
});

const notice = byId('notice');
if (notice && byId('notice-close')) {
    notice.hidden = remembered('notice', 0) === Number(notice.dataset.notice);
    byId('notice-close').addEventListener('click', () => {
        remember('notice', Number(notice.dataset.notice));
        notice.hidden = true;
    });
}
