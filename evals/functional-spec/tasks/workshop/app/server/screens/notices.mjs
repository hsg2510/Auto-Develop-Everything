import { dayLabel } from '../domain/calendar.mjs';
import { button, esc } from '../html.mjs';

function noticePage({ data }) {
    const items = data.notices.map(
        (one, at) =>
            `<li>${esc(one.title)} (${esc(one.by)})${at === 0 ? ' · 첫 화면에 보이는 중' : ''} ${button(`/staff/notices/${one.id}/remove`, '지우기')}</li>`
    );
    return {
        title: '공지 쓰기',
        scripts: ['notices'],
        body: `<h1>공지 쓰기</h1><form method="post" action="/staff/notices" id="notice-form">
<p><label>제목 <input name="title" autocomplete="off"></label></p><p><label>내용 <textarea name="text"></textarea></label></p>
<p><label><input type="checkbox" name="fixed"> 닫지 못하게 하기</label></p><button>올리기</button></form>
<h2>올린 공지</h2>${items.length > 0 ? `<ul>${items.join('')}</ul>` : '<p>올린 공지가 없습니다.</p>'}`,
    };
}
function daysPage({ data }) {
    const items = data.closedDays.map(
        (day) => `<li>${dayLabel(day)} ${button('/staff/days/reopen', '다시 열기', { day })}</li>`
    );
    return {
        title: '쉬는 날',
        body: `<h1>쉬는 날</h1><p>월요일은 언제나 쉽니다. 그 밖에 쉴 날을 더합니다.</p>
<form method="post" action="/staff/days" id="days"><label>날짜 <input type="date" name="day"></label> <button>쉬는 날로 두기</button></form>
${items.length > 0 ? `<ul>${items.join('')}</ul>` : '<p>더한 쉬는 날이 없습니다.</p>'}`,
    };
}
export function noticeRoutes(shop) {
    const { notices, calendar } = shop;
    const act = (path, to, need, work) => [
        'POST',
        path,
        ({ user, params, form, say, go }) => {
            say(work({ user, params, form }));
            go(to);
        },
        need,
    ];
    return [
        ['GET', '/staff/notices', () => noticePage(shop), 'notices'],
        act('/staff/notices', '/staff/notices', 'notices', ({ user, form }) => {
            notices.write(user, form);
            return '공지를 올렸습니다.';
        }),
        act('/staff/notices/:id/remove', '/staff/notices', 'notices', ({ params }) => {
            notices.remove(params.id);
            return '공지를 지웠습니다.';
        }),
        ['GET', '/staff/days', () => daysPage(shop), 'days'],
        act('/staff/days', '/staff/days', 'days', ({ form }) => {
            calendar.close(form.day);
            return `${dayLabel(form.day)}에 쉽니다.`;
        }),
        act('/staff/days/reopen', '/staff/days', 'days', ({ form }) => {
            calendar.reopen(form.day);
            return '다시 엽니다.';
        }),
    ];
}
