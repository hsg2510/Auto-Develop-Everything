import { esc, table, won } from '../html.mjs';
import { Refusal } from '../web.mjs';

const STEP = 500;

function auctionPage({ data }) {
    const rows = (data.lots ?? []).map((lot) => [
        esc(lot.name),
        won(lot.price),
        lot.bidder ? esc(lot.bidder) : '아직 없음',
        `<form method="post" action="/auction/${lot.id}/bid"><label>부를 값 <input name="price" inputmode="numeric"></label><button>값 부르기</button></form>`,
    ]);
    return {
        title: '공구 경매',
        body: `<h1>공구 경매</h1><p>오래된 공구를 ${won(STEP)} 단위로 값을 불러 가져갑니다.</p>${table('나온 공구', ['공구', '지금 값', '부른 사람', ''], rows, '나온 공구가 없습니다.')}`,
    };
}
function bid(lot, user, price) {
    if (price < lot.price + STEP)
        throw new Refusal(`${won(lot.price + STEP)}부터 부를 수 있습니다.`);
    if (lot.bidder === user.name) throw new Refusal('이미 가장 높은 값을 불렀습니다.');
    lot.price = price;
    lot.bidder = user.name;
}
export function auctionRoutes(shop) {
    return [
        ['GET', '/auction', () => auctionPage(shop)],
        [
            'POST',
            '/auction/:id/bid',
            ({ user, params, form, say, go }) => {
                const lot = shop.data.lots.find((one) => one.id === Number(params.id));
                if (!lot) throw new Refusal('없는 공구입니다', 404);
                bid(lot, user, Number(form.price));
                say('값을 불렀습니다.');
                go('/auction');
            },
        ],
    ];
}
