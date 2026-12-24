import { monthOf } from '../core/calendar.mjs';
import { Refusal } from '../core/refusal.mjs';
import {
    closingPage,
    salesCsv,
    salesPage,
    settingsPage,
    settlementPage,
} from '../desk/money-pages.mjs';
import { deskBookPage, deskBooksPage, deskOrdersPage, returnsPage } from '../desk/pages.mjs';
import { PARCEL } from '../orders/parcels.mjs';

function parcelRoutes(shop) {
    const pick = (user, id, no) => {
        const order = shop.orders.get(user, id);
        return { order, parcel: shop.delivery.parcel(order, no) };
    };
    return [
        [
            'GET',
            '/desk/orders',
            'staff',
            ({ query }) => {
                const state = query.get('state') ?? '';
                return deskOrdersPage(shop, Object.hasOwn(PARCEL, state) ? state : '');
            },
        ],
        [
            'POST',
            '/desk/orders/send',
            'staff',
            ({ user, form, say, go }) => {
                const chosen = form.getAll('parcel').map((key) => pick(user, ...key.split('-')));
                if (chosen.length === 0) throw new Refusal('보낼 꾸러미를 고르세요.');
                const sent = shop.delivery.sendAll(chosen);
                say(`고른 꾸러미 ${chosen.length}개 가운데 ${sent}개를 보냈습니다.`);
                go('/desk/orders');
            },
        ],
        [
            'POST',
            '/desk/orders/:id/:no/arrive',
            'staff',
            ({ user, params, say, go }) => {
                const { order, parcel } = pick(user, params.id, params.no);
                shop.delivery.arrive(order, parcel);
                say('도착으로 바꿨습니다.');
                go('/desk/orders');
            },
        ],
    ];
}
function returnRoutes(shop) {
    return [
        ['GET', '/desk/returns', 'keeper', () => returnsPage(shop)],
        [
            'POST',
            '/desk/returns/:id/accept',
            'keeper',
            ({ user, params, say, go }) => {
                shop.refunds.accept(shop.orders.get(user, params.id));
                say('반품을 받고 환불했습니다.');
                go('/desk/returns');
            },
        ],
        [
            'POST',
            '/desk/returns/:id/refuse',
            'keeper',
            ({ user, params, form, say, go }) => {
                shop.refunds.refuse(shop.orders.get(user, params.id), form.get('why') ?? '');
                say('반품을 거절했습니다.');
                go('/desk/returns');
            },
        ],
        [
            'POST',
            '/reviews/:id/hide',
            'keeper',
            ({ params, say, go }) => {
                const isHidden = shop.reviews.toggle(params.id);
                say(isHidden ? '후기를 숨겼습니다.' : '후기를 다시 보입니다.');
                go(`/books/${shop.reviews.bookOf(params.id)}`);
            },
        ],
    ];
}
function bookRoutes(shop) {
    return [
        ['GET', '/desk/books', 'keeper', () => deskBooksPage(shop)],
        [
            'POST',
            '/desk/books/prices',
            'keeper',
            ({ user, form, say, go }) => {
                const ids = form.getAll('book');
                const count = shop.catalog.editPrices(user, ids, Number(form.get('percent')));
                say(`고른 책 ${ids.length}종 가운데 ${count}종의 값을 바꿨습니다.`);
                go('/desk/books');
            },
        ],
        [
            'GET',
            '/desk/books/:id',
            'keeper',
            ({ params }) => deskBookPage(shop, shop.catalog.get(params.id)),
        ],
        [
            'POST',
            '/desk/books/:id',
            'keeper',
            ({ user, params, form, say, go }) => {
                shop.catalog.edit(user, params.id, {
                    price: Number(form.get('price')),
                    stock: Number(form.get('stock')),
                    seenStock: Number(form.get('seenStock')),
                    onSale: form.get('onSale') === 'on',
                });
                say('저장했습니다.');
                go(`/desk/books/${params.id}`);
            },
        ],
    ];
}
function moneyRoutes(shop) {
    const monthIn = (query) => query.get('month') ?? monthOf(shop.calendar.today);
    return [
        ['GET', '/desk/sales', 'keeper', ({ query }) => salesPage(shop, monthIn(query))],
        ['GET', '/desk/sales.csv', 'keeper', ({ query }) => salesCsv(shop, monthIn(query))],
        ['GET', '/desk/settlement', 'staff', ({ query }) => settlementPage(shop, monthIn(query))],
        ['GET', '/desk/settings', 'keeper', () => settingsPage(shop)],
        [
            'POST',
            '/desk/settings',
            'keeper',
            ({ user, form, say, go }) => {
                const count = shop.settings.change(user, (name) => form.get(name));
                say(count > 0 ? '저장했습니다. 다음 주문부터 씁니다.' : '바뀐 금액이 없습니다.');
                go('/desk/settings');
            },
        ],
        ['GET', '/desk/closing', 'keeper', () => closingPage(shop)],
        [
            'POST',
            '/desk/closing',
            'keeper',
            ({ form, say, go }) => {
                shop.closing.close(Number(form.get('days')), form.get('checked') === 'on');
                say('마감했습니다.');
                go('/desk/closing');
            },
        ],
    ];
}
export function deskRoutes(shop) {
    return [
        ...parcelRoutes(shop),
        ...returnRoutes(shop),
        ...bookRoutes(shop),
        ...moneyRoutes(shop),
    ];
}
