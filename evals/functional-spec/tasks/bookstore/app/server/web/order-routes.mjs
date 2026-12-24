import { Refusal } from '../core/refusal.mjs';
import { checkoutPage } from '../orders/cart-pages.mjs';
import { orderPage, ordersPage, takeBackPage } from '../orders/pages.mjs';

function choiceOf(parameters) {
    const typed = (parameters.get('points') ?? '').trim();
    const isGift = parameters.get('gift') === 'on';
    return {
        coupon: parameters.get('coupon') ?? '',
        shippingCoupon: parameters.get('shippingCoupon') ?? '',
        points: typed === '' ? 0 : Number(typed),
        island: parameters.get('island') === 'on',
        split: parameters.get('split') === 'on',
        gift: isGift && {
            to: parameters.get('to') ?? '',
            message: (parameters.get('message') ?? '').trim(),
        },
    };
}
const PLAIN = { coupon: '', shippingCoupon: '', points: 0, gift: false };

/** 조건에 맞지 않는 선택이면 이유를 알리고 할인을 뺀 금액을 보인다. */
function checkout(shop, { user, query, session, go }) {
    const choice = query.has('calc')
        ? choiceOf(query)
        : { ...PLAIN, island: user.lastIsland ?? false, split: false };
    try {
        return checkoutPage(shop, user, choice, shop.orders.plan(user, choice).sum);
    } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        session.notice = error.message;
    }
    const plain = { ...PLAIN, island: choice.island, split: choice.split };
    try {
        return checkoutPage(shop, user, plain, shop.orders.plan(user, plain).sum);
    } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        return go('/cart');
    }
}
function place(shop, { user, form, say, go }) {
    try {
        const expected = Number(form.get('expected'));
        const { id } = shop.orders.place(user, { ...choiceOf(form), expected });
        say('주문했습니다.');
        go(`/orders/${id}`);
    } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        say(error.message);
        go(`/checkout?${form}`);
    }
}

function availableFor(shop, order, kind) {
    const available =
        kind === 'cancel' ? shop.refunds.cancellable(order) : shop.refunds.returnable(order);
    if (available.length === 0)
        throw new Refusal(kind === 'cancel' ? '취소할 책이 없습니다.' : '반품할 책이 없습니다.');
    return available;
}
function takeBack(shop, kind, { user, params, query, session }) {
    const order = shop.orders.get(user, params.id);
    const available = availableFor(shop, order, kind);
    const typed = (id) => query.get(`count-${id}`);
    const reason = query.get('reason') ?? '';
    const view = { kind, available, typed, reason };
    if (!query.has('see')) return takeBackPage(order, view);
    try {
        const picks = shop.refunds.picks(available, typed);
        if (kind === 'return') shop.refunds.checkReason(order, reason);
        const plan = shop.refunds.estimate(order, picks, { kind, reason });
        return takeBackPage(order, { ...view, plan });
    } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        session.notice = error.message;
        return takeBackPage(order, view);
    }
}
function takeBackNow(shop, kind, { user, params, form, say, go }) {
    const order = shop.orders.get(user, params.id);
    const picks = shop.refunds.picks(availableFor(shop, order, kind), (id) =>
        form.get(`count-${id}`)
    );
    if (kind === 'cancel') {
        shop.refunds.cancel(order, picks);
        say('취소했습니다.');
    } else {
        shop.refunds.request(order, picks, form.get('reason') ?? '');
        say('반품을 신청했습니다.');
    }
    go(`/orders/${order.id}`);
}

export function orderRoutes(shop) {
    const kinds = ['cancel', 'return'].flatMap((kind) => [
        ['GET', `/orders/:id/${kind}`, 'customer', (at) => takeBack(shop, kind, at)],
        ['POST', `/orders/:id/${kind}`, 'customer', (at) => takeBackNow(shop, kind, at)],
    ]);
    return [
        ['GET', '/checkout', 'customer', (at) => checkout(shop, at)],
        ['POST', '/checkout', 'customer', (at) => place(shop, at)],
        ['GET', '/orders', 'customer', ({ user }) => ordersPage(shop, user)],
        [
            'GET',
            '/orders/:id',
            'customer',
            ({ user, params }) => orderPage(shop, user, shop.orders.get(user, params.id)),
        ],
        [
            'POST',
            '/orders/:id/confirm',
            'customer',
            ({ user, params, say, go }) => {
                shop.delivery.confirm(shop.orders.get(user, params.id));
                say('구매를 확정했습니다.');
                go(`/orders/${params.id}`);
            },
        ],
        ...kinds,
    ];
}
