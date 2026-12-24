import { dayLabel, timeAt } from '../clock.mjs';
import { button, link, table, won } from '../web/html.mjs';

export function closingPage({ store, closing }, user) {
    const day = closing.next();
    const left =
        day === undefined ? [] : store.visitsOn(day).filter(({ status }) => status === 'booked');
    const next =
        day === undefined
            ? '<p>오늘까지 모두 마감했습니다.</p>'
            : `<p>다음에 마감할 날: <strong>${dayLabel(day)}</strong></p>
<p>아직 ‘예약됨’인 예약: ${left.length}건</p>${button('/closing', '마감하기')}`;
    const rows = closing
        .recent(10)
        .map(({ date, by, done, missed, cancelled, fees }, index) => [
            dayLabel(timeAt(date)),
            `${done}건`,
            `${missed}건`,
            `${cancelled}건`,
            won(fees),
            by,
            link(`/closing/${date}.csv`, '내려받기') +
                (index === 0 && user.role === 'manager'
                    ? button('/closing/reopen', '마감 취소')
                    : ''),
        ]);
    const heads = ['날짜', '진료 끝', '오지 않음', '취소', '진료비', '마감한 사람', '할 일'];
    return `<h1>하루 마감</h1>${next}${table('최근 마감', heads, rows, '마감한 날이 없습니다.')}`;
}
/** 엑셀에서 한글이 깨지지 않게 앞에 표시(BOM)를 붙인다. */
export function closingCsv(store, rows, labels) {
    const cell = (value) => `"${String(value).replaceAll('"', '""')}"`;
    const lines = rows.map(({ visit, name, phone, fee }) =>
        [
            labels.time(visit),
            name,
            phone,
            store.doctor(visit.doctor).name,
            labels.kind(visit),
            labels.status(visit),
            fee,
        ]
            .map((value) => cell(value))
            .join(',')
    );
    return `\uFEFF${['시간,환자,연락처,의사,진료,상태,진료비', ...lines].join('\r\n')}\r\n`;
}
