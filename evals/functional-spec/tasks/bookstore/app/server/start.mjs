import { createData } from './data.mjs';
import { bookPage, booksPage, cartPage, layout, loginPage, orderPage, ordersPage } from './pages.mjs';
import { Shop } from './shop.mjs';
import { createSite, Refusal } from './web.mjs';

const shop = new Shop(createData());
function customer(user) {
    if (user.role !== 'customer') throw new Refusal('손님만 쓸 수 있습니다', 403);
}
function choiceOf(read) {
    const typed = (read('points') ?? '').trim();
    return {
        code: (read('code') ?? '').trim().toUpperCase(),
        points: typed === '' ? 0 : Number(typed),
        island: read('island') === 'on',
    };
}
const plain = { code: '', points: 0, island: false };
const routes = [
    ['GET', '/login', () => loginPage(shop.data.people)],
    ['POST', '/login', ({ form, session, go }) => ((session.user = form.id), go('/'))],
    ['POST', '/logout', ({ session, go }) => (delete session.user, go('/login'))],
    ['GET', '/', ({ user }) => booksPage(shop, user)],
    ['GET', '/books/:id', ({ user, params }) => bookPage(shop, user, shop.book(params.id))],
    [
        'POST',
        '/books/:id/reviews',
        ({ user, params, form, say, go }) => {
            shop.review(user, params.id, Number(form.stars), form.text ?? '');
            say('후기를 올렸습니다.');
            go(`/books/${params.id}`);
        },
    ],
    [
        'POST',
        '/books/:id/change',
        ({ user, params, form, say, go }) => {
            shop.change(user, params.id, { price: Number(form.price), stock: Number(form.stock) });
            say('바꿨습니다.');
            go(`/books/${params.id}`);
        },
    ],
    [
        'GET',
        '/cart',
        ({ user, query, session }) => {
            customer(user);
            const choice = choiceOf((name) => query.get(name));
            if (shop.lines(user).length === 0) return cartPage(shop, user, plain);
            try {
                return cartPage(shop, user, choice, shop.quote(user, choice));
            } catch (error) {
                if (!(error instanceof Refusal)) throw error;
                session.notice = error.message;
                return cartPage(shop, user, plain, shop.quote(user, plain));
            }
        },
    ],
    [
        'POST',
        '/cart/:id/add',
        ({ user, params, say, go }) => {
            customer(user);
            shop.add(user, params.id);
            say('장바구니에 담았습니다.');
            go('/');
        },
    ],
    [
        'POST',
        '/cart/:id',
        ({ user, params, form, go }) => {
            customer(user);
            shop.put(user, params.id, Number(form.count));
            go('/cart');
        },
    ],
    ['GET', '/orders', ({ user }) => ordersPage(shop, user)],
    [
        'POST',
        '/orders',
        ({ user, form, say, go }) => {
            customer(user);
            const { id } = shop.order(user, choiceOf((name) => form[name]));
            say('주문했습니다.');
            go(`/orders/${id}`);
        },
    ],
    ['GET', '/orders/:id', ({ user, params }) => orderPage(shop, user, shop.find(user, params.id))],
    [
        'POST',
        '/orders/:id/:move',
        ({ user, params, say, go }) => {
            shop.move(user, shop.find(user, params.id), params.move);
            say('처리했습니다.');
            go(`/orders/${params.id}`);
        },
    ],
];
const port = Number(process.env.PORT ?? 4320);
createSite({ routes, layout, userOf: ({ user }) => shop.person(user) }).listen(port, '127.0.0.1', () =>
    console.log(`http://127.0.0.1:${port}`)
);
