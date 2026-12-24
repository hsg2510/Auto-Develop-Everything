import { THICKNESSES, WOODS } from '../../public/prices.js';
import { esc, options, won } from '../html.mjs';

function quotePage({ stock, flags }) {
    const woods = Object.entries(WOODS).map(([key, { name }]) => {
        const none = stock.boardsLeft(key) === 0;
        return `<option value="${key}"${none ? ' disabled' : ''}>${name}${none ? ' (품절)' : ''}</option>`;
    });
    const letters = flags.laser
        ? '<label><input type="checkbox" name="letters"> 글자 새기기 (5,000원)</label>'
        : '';
    return {
        title: '재료 견적',
        scripts: ['quote'],
        body: `<h1>재료 견적</h1><div role="tablist" aria-label="재료 종류">
<button type="button" role="tab" id="tab-board" aria-controls="board" aria-selected="true">판재</button>
<button type="button" role="tab" id="tab-beam" aria-controls="beam" aria-selected="false" tabindex="-1">각재</button></div>
<form id="board" role="tabpanel" aria-labelledby="tab-board">
<label>나무 <select name="wood"><option value="">고르세요</option>${woods.join('')}</select></label>
<label>너비(cm) <input name="width" inputmode="numeric" autocomplete="off"></label>
<label>두께 <select name="thickness">${options(THICKNESSES.map((one) => [one, `${one}mm`]))}</select></label>
<label>장수 <input name="count" inputmode="numeric" value="1" autocomplete="off"></label>
<label><input type="checkbox" name="edge" disabled> 모서리 가공 (한 장에 3,000원)</label>${letters}
<p id="board-price" aria-live="polite"></p>
<button type="button" id="keep-board" disabled>견적 남기기</button> <button id="order" disabled>재료 신청</button></form>
<form id="beam" role="tabpanel" aria-labelledby="tab-beam" hidden>
<label>길이(cm) <input name="long" inputmode="numeric" autocomplete="off"></label>
<label><input type="checkbox" name="dried"> 말린 나무로</label>
<p id="beam-price" aria-live="polite"></p>
<button type="button" id="keep-beam" disabled>견적 남기기</button><p>각재는 카운터에서 바로 삽니다.</p></form>
<p id="answer" role="status"></p>
<section aria-label="최근 견적"><h2>최근 견적</h2><ul id="kept"></ul><button type="button" id="kept-clear" hidden>비우기</button></section>`,
    };
}
export function quoteRoutes(shop) {
    const { stock } = shop;
    return [
        ['GET', '/quote', () => quotePage(shop)],
        [
            'POST',
            '/orders',
            ({ user, form }) => {
                const { title, price } = stock.order(user, form);
                return {
                    json: { message: `${title} 신청했습니다. 카운터에서 ${won(price)}을 내세요.` },
                };
            },
        ],
        [
            'POST',
            '/orders/:id/cancel',
            ({ user, params, say, go }) => {
                stock.cancel(user, params.id);
                say('재료 신청을 거두었습니다.');
                go('/my');
            },
        ],
    ];
}
export function orderLine(order, name = '') {
    return `${name ? `${esc(name)} · ` : ''}${order.title} · ${won(order.price)}`;
}
