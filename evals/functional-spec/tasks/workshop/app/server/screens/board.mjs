import { BENCHES } from '../domain/benches.mjs';
import { dayLabel } from '../domain/calendar.mjs';
import { table } from '../html.mjs';

function shownName(person) {
    return person.shown ? person.name : '회원';
}
function benchPanel({ benches, calendar, person }) {
    const { today } = calendar;
    const rows = Object.entries(benches.slots).map(([slot, { name }]) => [
        name,
        ...Object.keys(BENCHES).map((bench) => {
            if (benches.closed(today, slot)) return '–';
            const people = benches.at(bench, today, slot).map(({ who }) => shownName(person(who)));
            return `${benches.seatsLeft(bench, today, slot)}자리${people.length > 0 ? ` (${people.join(', ')})` : ''}`;
        }),
    ]);
    const heads = ['시간대', ...Object.values(BENCHES).map(({ name }) => name)];
    return `<h2>오늘 작업대</h2>${table('오늘 작업대', heads, rows, '')}`;
}
function toolPanel({ data, loans, person }) {
    const rows = data.loans
        .toSorted((a, b) => a.due.localeCompare(b.due))
        .map((loan) => [loans.tool(loan.tool).name, person(loan.who).name, dayLabel(loan.due)]);
    const heads = ['공구', '빌린 사람', '돌려줄 날'];
    return `<h2>나간 공구</h2>${table('나간 공구', heads, rows, '모두 공방에 있습니다.')}`;
}
function classPanel({ classes }) {
    const rows = classes
        .list({})
        .slice(0, 3)
        .map((one) => [one.title, dayLabel(one.date), `${classes.left(one)}자리`]);
    return `<h2>다가오는 강습</h2>${table('다가오는 강습', ['강습', '날짜', '남은 자리'], rows, '없습니다.')}`;
}
function panels(shop) {
    return [benchPanel, toolPanel, classPanel]
        .map((panel) => `<section class="panel">${panel(shop)}</section>`)
        .join('');
}
/** 문 앞 태블릿이 띄워 두는 화면. 로그인하지 않는다. */
export function boardRoutes(shop) {
    return [
        [
            'GET',
            '/board',
            () => ({
                title: '문 앞 화면',
                bare: true,
                scripts: ['board'],
                body: `<h1>동네 공방 · ${dayLabel(shop.calendar.today)}</h1><div id="panels">${panels(shop)}</div>`,
            }),
            'open',
        ],
        [
            'GET',
            '/board/panels',
            () => ({ file: { type: 'text/html;charset=utf-8', text: panels(shop) } }),
            'open',
        ],
    ];
}
