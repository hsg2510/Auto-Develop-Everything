import { byId, remember, remembered } from './kit.js';

const DISCOUNT = 15;

/** 봄맞이 행사 동안 첫 화면 위에 띠를 띄운다. */
export function showSpringBanner() {
    if (remembered('spring', false)) return;
    const banner = document.createElement('aside');
    banner.setAttribute('aria-label', '봄맞이 행사');
    banner.innerHTML = `<p>봄맞이 행사! 이번 달에는 모든 판재가 ${DISCOUNT}% 쌉니다.</p><a href="/quote">견적 보기</a> <button type="button" id="spring-close">그만 보기</button>`;
    document.querySelector('main').prepend(banner);
    byId('spring-close').addEventListener('click', () => {
        remember('spring', true);
        banner.remove();
    });
}
