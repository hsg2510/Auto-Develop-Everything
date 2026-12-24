import { dayLabel } from '../domain/calendar.mjs';
import { button, table } from '../html.mjs';
import { orderLine } from './quote.mjs';

function counterPage({ loans, stock, person, data }) {
    const back = loans.returning().map((loan) => {
        const { id, name } = loans.tool(loan.tool);
        return [
            `<label><input type="checkbox" name="tool" value="${id}"> ${name}</label>`,
            person(loan.who).name,
            loans.lateDays(loan) > 0 ? `${loans.lateDays(loan)}일 늦음` : '제때',
            `<label><input type="checkbox" name="damaged" value="${id}" disabled> ${name} 상함</label>`,
        ];
    });
    const out = data.loans
        .filter((loan) => loans.tool(loan.tool).state === 'out')
        .toSorted((a, b) => a.due.localeCompare(b.due))
        .map((loan) => [
            loans.tool(loan.tool).name,
            person(loan.who).name,
            dayLabel(loan.due),
            loans.lateDays(loan) > 0 ? `${loans.lateDays(loan)}일 늦음` : '',
        ]);
    const orders = stock
        .preparing()
        .map((one) => [
            orderLine(one, person(one.who).name),
            button(`/staff/orders/${one.id}/hand-over`, '내주기'),
        ]);
    const receive =
        back.length > 0
            ? '<p><label><input type="checkbox" id="all"> 모두 고르기</label> <button id="receive" disabled>고른 0건 받기</button></p>'
            : '';
    return {
        title: '카운터',
        scripts: ['counter'],
        body: `<h1>카운터</h1><h2>돌아온 공구</h2><form method="post" action="/staff/returns" id="returns">
${table('돌아온 공구', ['공구', '빌린 사람', '늦음', '상함'], back, '돌아온 공구가 없습니다.')}${receive}</form>
<h2>내줄 재료</h2>${table('내줄 재료', ['재료', '할 일'], orders, '내줄 재료가 없습니다.')}
<h2>아직 나가 있는 공구</h2>${table('나가 있는 공구', ['공구', '빌린 사람', '돌려줄 날', '늦음'], out, '모두 돌아왔습니다.')}`,
    };
}
export function counterRoutes(shop) {
    const { loans, stock } = shop;
    return [
        ['GET', '/staff/counter', () => counterPage(shop), 'counter'],
        [
            'POST',
            '/staff/returns',
            ({ fields, say, go }) => {
                const damaged = new Set(fields.getAll('damaged'));
                const chosen = fields.getAll('tool');
                for (const id of chosen) loans.receive(id, damaged.has(id));
                say(`${chosen.length}건 받았습니다.`);
                go('/staff/counter');
            },
            'counter',
        ],
        [
            'POST',
            '/staff/orders/:id/hand-over',
            ({ params, say, go }) => {
                stock.handOver(params.id);
                say('재료를 내주었습니다.');
                go('/staff/counter');
            },
            'counter',
        ],
    ];
}
