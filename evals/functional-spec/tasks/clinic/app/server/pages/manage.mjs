import { PARTS } from '../config/clinic.mjs';
import { dayLabel, timeAt } from '../clock.mjs';
import { JOURNAL_KINDS } from '../services/journal.mjs';
import { button, esc, input, list, select, table, won } from '../web/html.mjs';

export function daysOffPage({ store, daysOff }, user) {
    const isMine = ({ target }) => user.role === 'manager' || target === user.id;
    const items = daysOff.upcoming().map((one) => {
        const text = `${dayLabel(timeAt(one.date))} · ${daysOff.targetName(one.target)} · ${PARTS[one.part]} · ${esc(one.reason)}`;
        return isMine(one) ? text + button(`/days-off/${one.id}/remove`, '지우기') : text;
    });
    const doctors = store.doctors.map(({ id, name }) => [id, name]);
    const targets =
        user.role === 'manager'
            ? [['all', '의원 전체'], ...doctors]
            : doctors.filter(([id]) => id === user.id);
    return `<h1>휴진</h1><p>휴진을 넣으면 그 시간의 예약은 취소되고 환자에게 알림이 갑니다.</p>
${list(items, '앞으로 휴진이 없습니다.')}<h2>휴진 넣기</h2><form method="post" action="/days-off">
${select('누구', 'target', targets)}${input('날짜', 'date', '', 'type="date" required')}
${select('시간', 'part', Object.entries(PARTS))}${input('이유', 'reason', '', 'required')}<button>넣기</button></form>`;
}
export function statsPage({ month, months, rows }) {
    const cells = rows.map(({ name, done, missed, cancelled, missedRate, fees }) => [
        name,
        `${done}건`,
        `${missed}건`,
        `${cancelled}건`,
        missedRate === undefined ? '-' : `${missedRate}%`,
        won(fees),
    ]);
    const heads = ['의사', '진료 끝', '오지 않음', '취소', '오지 않은 비율', '진료비'];
    return `<h1>통계</h1><form>${select('달', 'month', months, month)}<button>보기</button></form>
${table(`${month} 의사별`, heads, cells)}
<p>오지 않은 비율은 올 예정이던 예약 가운데 오지 않은 예약입니다. 취소한 예약은 비율에 넣지 않습니다.</p>`;
}
export function logPage(entries, kind) {
    const kinds = [['', '모두'], ...Object.entries(JOURNAL_KINDS)];
    const items = entries.map(
        (one) => `${JOURNAL_KINDS[one.kind]} · ${esc(one.by)} · ${esc(one.text)}`
    );
    return `<h1>작업 기록</h1><form>${select('종류', 'kind', kinds, kind)}<button>보기</button></form>
${list(items, '기록이 없습니다.')}`;
}
