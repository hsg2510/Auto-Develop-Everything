import { may, ROLE } from '../access.mjs';
import { dayLabel } from '../domain/calendar.mjs';
import { esc } from '../html.mjs';
import { Refusal } from '../web.mjs';

const HOURS = [
    ['화요일–토요일', '10:00–21:00'],
    ['일요일', '10:00–18:00'],
    ['월요일', '쉽니다'],
];

function noticeCard(notice) {
    if (!notice) return '';
    const close = notice.fixed ? '' : '<button type="button" id="notice-close">닫기</button>';
    return `<section id="notice" data-notice="${notice.id}" aria-label="공지"><h2>${esc(notice.title)}</h2><p>${esc(notice.text)}</p>${close}</section>`;
}
function hours() {
    const rows = HOURS.map(
        ([days, time]) => `<tr><th scope="row">${days}</th><td>${time}</td></tr>`
    );
    return `<section aria-label="여는 시간"><h2>여는 시간</h2>
<table class="wide">${rows.join('')}</table><p class="narrow">화–토 10–21시 · 일 10–18시 · 월 쉼</p></section>`;
}
function lateNote({ loans }, user) {
    return loans
        .of(user)
        .filter((loan) => loans.lateDays(loan) > 0)
        .map(
            (loan) =>
                `<p class="warn">‘${loans.tool(loan.tool).name}’ 반납이 ${loans.lateDays(loan)}일 늦었습니다.</p>`
        )
        .join('');
}
function homePage(shop, user) {
    const { loans, classes, stock, notices, calendar } = shop;
    const free = loans.search({ free: '1', user }).length;
    const lessons = classes
        .list({ open: '1' })
        .map(
            (one) => `<li><a href="/classes/${one.id}">${one.title}</a> ${dayLabel(one.date)}</li>`
        );
    const team = may(user, 'counter')
        ? `<h2>운영</h2><ul><li>받을 공구 ${loans.returning().length}건</li><li>내줄 재료 ${stock.preparing().length}건</li><li>모자란 재료 ${stock.list({ low: '1' }).length}가지</li></ul>`
        : '';
    const news = user.news
        ? `<h2>자리가 남은 강습</h2>${lessons.length > 0 ? `<ul>${lessons.join('')}</ul>` : '<p>지금은 없습니다.</p>'}`
        : '';
    return {
        title: '첫 화면',
        body: `<h1>동네 공방</h1><p>오늘은 ${dayLabel(calendar.today)}입니다.</p>${lateNote(shop, user)}
${noticeCard(notices.latest())}<p>지금 빌릴 수 있는 공구 ${free}개</p>${news}${team}${hours()}`,
    };
}
function helpPage() {
    return {
        title: '이용 안내',
        body: `<h1>이용 안내</h1>
<h2>공구</h2><p>공구는 정한 날까지 카운터로 돌려주세요. 돌려주기 전에 ‘내 공방’에서 반납을 신청하면 빨리 받습니다.</p>
<p>전동 공구를 처음 쓰는 분은 안전 교육을 먼저 들으세요.</p>
<h2>재료</h2><p>판재는 한 번에 10장부터 10% 싸게 드립니다. 모서리 가공비는 깎아 드리지 않습니다.</p>
<h2>작업대</h2><p>쓰고 난 자리는 다음 사람을 위해 치워 주세요. 못 오게 되면 전날까지 예약을 거둡니다.</p>
<h2>글쇠</h2><p>공구 화면에서 <kbd>/</kbd>를 누르면 찾는 칸으로 갑니다.</p>`,
    };
}
function loginPage(people) {
    const buttons = people.map(
        ({ id, name, role }) =>
            `<form method="post" action="/login"><input type="hidden" name="id" value="${id}"><button>${name} (${ROLE[role]})</button></form>`
    );
    return { title: '들어가기', body: `<h1>누구로 들어갈까요?</h1>${buttons.join('')}` };
}
export function homeRoutes(shop) {
    return [
        ['GET', '/login', () => loginPage(shop.data.people), 'open'],
        [
            'POST',
            '/login',
            ({ form, session, go }) => {
                const user = shop.person(form.id);
                if (!user) throw new Refusal('모르는 사람입니다.');
                session.user = user.id;
                go(user.start);
            },
            'open',
        ],
        [
            'POST',
            '/logout',
            ({ session, go }) => {
                delete session.user;
                go('/login');
            },
        ],
        ['GET', '/', ({ user }) => homePage(shop, user)],
        ['GET', '/help', () => helpPage()],
    ];
}
