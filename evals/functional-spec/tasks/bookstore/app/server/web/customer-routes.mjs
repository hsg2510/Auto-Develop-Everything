import { SORTS } from '../catalog/catalog.mjs';
import { bookPage, booksPage } from '../catalog/pages.mjs';
import { alertsPage, couponsPage, helpPage, pointsPage } from '../members/pages.mjs';
import { cartPage } from '../orders/cart-pages.mjs';
import { giftsPage } from '../orders/pages.mjs';

function search({ query, session }) {
    const wanted = query.get('sort') ?? session.sort;
    session.sort = Object.hasOwn(SORTS, wanted ?? '') ? wanted : 'new';
    return {
        words: query.get('words') ?? '',
        category: query.get('category') ?? '',
        sort: session.sort,
    };
}

function done({ say, go }, text, to) {
    say(text);
    go(to);
}
function shopRoutes(shop) {
    return [
        ['GET', '/', 'any', (at) => booksPage(shop, at.user, search(at))],
        [
            'GET',
            '/books/:id',
            'any',
            ({ user, params }) => bookPage(shop, user, shop.catalog.get(params.id)),
        ],
        [
            'POST',
            '/books/:id/wait',
            'customer',
            (at) => {
                const { id } = shop.catalog.get(at.params.id);
                const isOn = shop.alerts.toggleWaiting(at.user, id);
                const text = isOn ? '다시 들어오면 알려 드립니다.' : '알림 신청을 취소했습니다.';
                done(at, text, `/books/${id}`);
            },
        ],
        [
            'POST',
            '/books/:id/reviews',
            'customer',
            (at) => {
                const { id } = shop.catalog.get(at.params.id);
                const stars = Number(at.form.get('stars'));
                const reward = shop.reviews.write(at.user, id, stars, at.form.get('text') ?? '');
                done(at, `후기를 올렸습니다. ${reward}점을 드렸습니다.`, `/books/${id}`);
            },
        ],
        [
            'POST',
            '/reviews/:id/edit',
            'customer',
            (at) => {
                const stars = Number(at.form.get('stars'));
                shop.reviews.rewrite(at.user, at.params.id, stars, at.form.get('text') ?? '');
                done(at, '후기를 고쳤습니다.', `/books/${shop.reviews.bookOf(at.params.id)}`);
            },
        ],
        [
            'POST',
            '/reviews/:id/delete',
            'customer',
            (at) => {
                shop.reviews.remove(at.user, at.params.id);
                done(at, '후기를 지웠습니다.', `/books/${shop.reviews.bookOf(at.params.id)}`);
            },
        ],
        ['GET', '/cart', 'customer', ({ user }) => cartPage(shop, user)],
        [
            'POST',
            '/cart/:id/add',
            'customer',
            (at) => {
                shop.cart.add(at.user, at.params.id);
                done(at, '장바구니에 담았습니다.', '/');
            },
        ],
        [
            'POST',
            '/cart/:id',
            'customer',
            ({ user, params, form, go }) => {
                shop.cart.put(user, params.id, Number(form.get('count')));
                go('/cart');
            },
        ],
    ];
}
function memberRoutes(shop) {
    return [
        ['GET', '/gifts', 'customer', ({ user }) => giftsPage(shop, user)],
        [
            'POST',
            '/gifts/:id/take',
            'customer',
            ({ user, params, form, say, go }) => {
                shop.delivery.takeGift(user, params.id, form.get('island') === 'on');
                say('선물을 받았습니다.');
                go('/gifts');
            },
        ],
        [
            'POST',
            '/gifts/:id/decline',
            'customer',
            ({ user, params, say, go }) => {
                shop.delivery.declineGift(user, params.id);
                say('선물을 사양했습니다.');
                go('/gifts');
            },
        ],
        ['GET', '/coupons', 'customer', ({ user }) => couponsPage(shop, user)],
        [
            'POST',
            '/coupons',
            'customer',
            ({ user, form, say, go }) => {
                say(`‘${shop.box.register(user, form.get('code') ?? '')}’ 쿠폰을 받았습니다.`);
                go('/coupons');
            },
        ],
        ['GET', '/points', 'customer', ({ user }) => pointsPage(shop, user)],
        ['GET', '/alerts', 'customer', ({ user }) => alertsPage(shop, user)],
        ['GET', '/help', 'any', () => helpPage(shop)],
    ];
}
export function customerRoutes(shop) {
    return [...shopRoutes(shop), ...memberRoutes(shop)];
}
