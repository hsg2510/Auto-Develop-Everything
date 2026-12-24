import { addDays } from './core/calendar.mjs';
import { GRADES } from './members/grade.mjs';

const EARNED_DAYS = 365;

function titles(lines) {
    const more = lines.length > 1 ? ` 외 ${lines.length - 1}종` : '';
    return `‘${lines[0].title}’${more}`;
}

/** 한 기능에서 일어난 일이 포인트, 등급, 장부, 알림에 어떻게 이어지는지 정한다. */
export function listen({ events, points, box, alerts, grades, ledger, person }) {
    events.on('order.placed', ({ order }) => ledger.receive(order));
    events.on('order.placed', ({ order, user }) => {
        if (!order.gift) return;
        const cost = `${order.sum.goods.toLocaleString('ko')}원`;
        const text = `${user.name} 님이 ${titles(order.lines)}(${cost})을 선물했습니다. 7일 안에 받아 주세요.`;
        alerts.send(order.gift.to, text, '/gifts');
    });
    events.on('order.refunded', ({ order, cash }) => ledger.payBack(order, cash));

    events.on('order.confirmed', ({ order, user }) => {
        const until = addDays(points.calendar.today, EARNED_DAYS);
        points.give(user, order.sum.earn, until, `주문 ${order.id} 적립`);
    });
    events.on('order.confirmed', ({ order, user }) => {
        grades.addPurchase(user, order.sum.discounted - order.points);
    });
    events.on('order.confirmed', ({ left }) => ledger.settle(left));

    events.on('grade.raised', ({ user }) => {
        box.issue(user, 'THANKS5000');
        const { label } = GRADES[user.grade];
        alerts.send(
            user.id,
            `${label} 등급이 되었습니다. 축하 쿠폰을 30일 안에 쓰세요.`,
            '/coupons'
        );
    });
    events.on('grade.lowered', ({ user }) => {
        alerts.send(user.id, `${GRADES[user.grade].label} 등급으로 바뀌었습니다.`, '/points');
    });

    events.on('parcel.sent', ({ order, parcel }) => {
        const text = `주문 ${order.id}의 꾸러미 ${parcel.no}을(를) 보냈습니다.`;
        alerts.send(order.owner, text, `/orders/${order.id}`);
        if (order.gift) alerts.send(order.gift.to, '선물이 출발했습니다.', '/gifts');
    });
    events.on('gift.answered', ({ order, by, answer }) => {
        alerts.send(order.owner, `${by.name} 님이 선물을 ${answer}.`, `/orders/${order.id}`);
    });
    events.on('gift.expired', ({ order }) => {
        const { name } = person(order.gift.to);
        const text = `${name} 님이 선물을 받지 않아 주문 ${order.id}을(를) 취소하고 전부 환불했습니다.`;
        alerts.send(order.owner, text, `/orders/${order.id}`);
    });
    events.on('return.accepted', ({ order }) => {
        const { cash, points: back } = order.refunds.at(-1);
        const text = `주문 ${order.id}의 반품을 받았습니다. ${cash.toLocaleString('ko')}원과 ${back.toLocaleString('ko')}점을 돌려드렸습니다.`;
        alerts.send(order.owner, text, `/orders/${order.id}`);
    });
    events.on('return.refused', ({ order, why }) => {
        const text = `주문 ${order.id}의 반품을 받을 수 없습니다: ${why}`;
        alerts.send(order.owner, text, `/orders/${order.id}`);
    });
    events.on('book.restocked', ({ book }) => alerts.restocked(book));
}
