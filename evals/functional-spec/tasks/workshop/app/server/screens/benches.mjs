import { BENCHES } from '../domain/benches.mjs';
import { dayLabel } from '../domain/calendar.mjs';
import { embed, options } from '../html.mjs';

function benchPage({ benches, calendar }) {
    const days = calendar.week().map((day) => {
        const open = calendar.isOpen(day);
        return `<option value="${day}"${open ? '' : ' disabled'}>${dayLabel(day)}${open ? '' : ' 쉼'}</option>`;
    });
    const kinds = Object.entries(BENCHES).map(([key, { name }]) => [key, name]);
    const slots = Object.entries(benches.slots).map(([key, { name }]) => [key, name]);
    return {
        title: '작업대',
        scripts: ['benches'],
        body: `<h1>작업대</h1><form id="bench-form">
<label>날짜 <select name="date"><option value="">고르세요</option>${days.join('')}</select></label>
<label>작업대 <select name="bench"><option value="">고르세요</option>${options(kinds)}</select></label>
<label>시간대 <select name="slot"><option value="">고르세요</option>${options(slots)}</select></label>
<p id="seats" aria-live="polite">날짜와 작업대와 시간대를 고르면 남은 자리가 보입니다.</p>
<p id="helper" hidden><label><input type="checkbox" name="helper"> 용접 도우미 부르기</label> <span id="helper-busy" hidden>그 시간에는 도우미가 다른 사람을 돕습니다.</span></p>
<button disabled>예약</button></form><p id="answer" role="status"></p>
<p>예약은 <a href="/my">내 공방</a>에서 거둡니다.</p>${embed('cells', benches.cells())}`,
    };
}
export function benchRoutes(shop) {
    const { benches } = shop;
    return [
        ['GET', '/benches', () => benchPage(shop)],
        [
            'POST',
            '/benches',
            ({ user, form }) => {
                benches.book(user, form);
                return {
                    json: {
                        message: `${benches.label(form)} 예약했습니다.`,
                        cell: benches.cell(form.bench, form.date, form.slot),
                    },
                };
            },
        ],
    ];
}
