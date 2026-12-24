import { dayLabel } from '../domain/calendar.mjs';
import { button, esc, table } from '../html.mjs';
import { orderLine } from './quote.mjs';

const ORDER_STATE = { preparing: '준비 중', taken: '받아 감' };

function callPart(shop, user) {
    const held = shop
        .heldFor(user)
        .map(
            (tool) =>
                `<li>‘${tool.name}’을 빌릴 차례입니다. <a href="/tools/${tool.id}">빌리러 가기</a> ${button(`/tools/${tool.id}/pass`, '양보하기')}</li>`
        );
    const asked = shop.repairs
        .of(user)
        .filter((one) => one.state === 'asking')
        .map(
            (one) => `<li>‘${esc(one.name)}’의 부품값을 <a href="/repairs">확인해 주세요</a>.</li>`
        );
    const messages = user.messages.map((text) => `<li>${esc(text)}</li>`);
    const all = [...held, ...asked, ...messages];
    if (all.length === 0) return '';
    const read = messages.length > 0 ? button('/my/read', '소식 지우기') : '';
    return `<section aria-label="확인할 것"><h2>확인할 것</h2><ul>${all.join('')}</ul>${read}</section>`;
}
function loanRows({ loans }, user) {
    return loans.of(user).map((loan) => {
        const tool = loans.tool(loan.tool);
        const late = loans.lateDays(loan);
        const more = loans.extendable(loan)
            ? button(`/my/loans/${tool.id}/extend`, '하루 더 쓰기')
            : '';
        return [
            `<a href="/tools/${tool.id}">${tool.name}</a>`,
            `${dayLabel(loan.due)}${late > 0 ? ` · ${late}일 늦음` : ''}`,
            tool.state === 'back'
                ? '카운터에서 받으면 끝납니다'
                : `${more}${button(`/my/loans/${tool.id}/return`, '반납 신청')}`,
        ];
    });
}
function myPage(shop, user) {
    const { benches, classes, stock } = shop;
    const bookings = benches
        .of(user)
        .map((one) => [
            `${benches.label(one)}${one.helper ? ' · 용접 도우미' : ''}`,
            benches.cancelable(one)
                ? button(`/my/bookings/${one.id}/cancel`, '예약 거두기')
                : '오늘 예약은 거둘 수 없습니다',
        ]);
    const lessons = classes
        .of(user)
        .map((one) => [
            `<a href="/classes/${one.id}">${one.title}</a>`,
            dayLabel(one.date),
            classes.cancelable(one)
                ? button(`/classes/${one.id}/cancel`, '신청 거두기')
                : '강습 하루 전부터는 거둘 수 없습니다',
        ]);
    const orders = stock
        .ordersOf(user)
        .map((one) => [
            orderLine(one),
            ORDER_STATE[one.state],
            one.state === 'preparing' ? button(`/orders/${one.id}/cancel`, '재료 거두기') : '',
        ]);
    return {
        title: '내 공방',
        body: `<h1>내 공방</h1><p>안전 교육: ${user.trained ? '마침' : '아직 듣지 않음'}</p>${callPart(shop, user)}
<h2>빌린 공구</h2>${table('빌린 공구', ['공구', '돌려줄 날', '할 일'], loanRows(shop, user), '빌린 공구가 없습니다.')}
<h2>작업대 예약</h2>${table('작업대 예약', ['예약', '할 일'], bookings, '예약이 없습니다.')}
<h2>신청한 강습</h2>${table('신청한 강습', ['강습', '날짜', '할 일'], lessons, '신청한 강습이 없습니다.')}
<h2>재료</h2>${table('신청한 재료', ['재료', '상태', '할 일'], orders, '신청한 재료가 없습니다.')}`,
    };
}
export function myRoutes(shop) {
    const { loans, benches } = shop;
    const act = (path, work) => [
        'POST',
        path,
        ({ user, params, say, go }) => {
            say(work(user, params.id));
            go('/my');
        },
    ];
    return [
        ['GET', '/my', ({ user }) => myPage(shop, user)],
        act('/my/read', (user) => {
            user.messages = [];
            return '소식을 지웠습니다.';
        }),
        act('/my/loans/:id/extend', (user, id) => {
            const due = loans.extend(user, id);
            return `${dayLabel(due)}까지 쓰세요.`;
        }),
        act('/my/loans/:id/return', (user, id) => {
            loans.giveBack(user, id);
            return '공구를 카운터로 가져다주세요.';
        }),
        act('/my/bookings/:id/cancel', (user, id) => {
            benches.cancel(user, id);
            return '예약을 거두었습니다.';
        }),
    ];
}
