import { KINDS } from '../config/clinic.mjs';
import { dateKey, dayLabel, timeLabel } from '../clock.mjs';
import { formState } from '../policy/questionnaire.mjs';
import { RECEPTION_ACTIONS } from '../services/reception.mjs';
import { statusLabel } from '../services/notices.mjs';
import { button, esc, facts, input, link, select, table } from '../web/html.mjs';
import { feeLabel, whenLabel } from './parts.mjs';
import { answerRows } from './visits.mjs';

function actionButtons({ reception, queue }, visit) {
    const buttons = reception
        .actionsFor(visit)
        .map((action) =>
            button(`/desk/visits/${visit.id}/act`, RECEPTION_ACTIONS[action].label, { action })
        );
    if (queue.placeOf(visit) > 0)
        buttons.push(
            button(`/desk/visits/${visit.id}/shift`, '앞으로', { direction: 'up' }),
            button(`/desk/visits/${visit.id}/shift`, '뒤로', { direction: 'down' })
        );
    return buttons.join('');
}
/** 고른 날의 예약을 시간 순서로 보여 준다. 취소한 예약은 빠진다. */
export function deskPage(clinic, { day, doctor }) {
    const { store, queue } = clinic;
    const visits = store
        .visitsOn(day)
        .filter((one) => one.status !== 'cancelled' && (!doctor || one.doctor === doctor));
    const rows = visits.map((visit) => {
        const place = queue.placeOf(visit);
        return [
            timeLabel(visit.start),
            link(`/desk/visits/${visit.id}`, store.person(visit.patient).name),
            store.doctor(visit.doctor).name,
            KINDS[visit.kind].label,
            formState(visit),
            place > 0 ? `${statusLabel(visit)} (${place}번째)` : esc(statusLabel(visit)),
            actionButtons(clinic, visit),
        ];
    });
    const doctors = [['', '모두'], ...store.doctors.map(({ id, name }) => [id, name])];
    const heads = ['시간', '환자', '의사', '진료', '문진표', '상태', '할 일'];
    return `<h1>예약 현황</h1><form>${input('날짜', 'day', dateKey(day), 'type="date"')}
${select('의사', 'doctor', doctors, doctor)}<button>보기</button></form>
${table(dayLabel(day), heads, rows, '이날은 예약이 없습니다.')}`;
}
export function deskVisitPage(clinic, visit) {
    const { store } = clinic;
    const { id, kind, status } = visit;
    const person = store.person(visit.patient);
    const owner = store.ownerOf(person.id);
    const rows = [
        ['환자', link(`/people/${person.id}`, person.name)],
        ['시간', whenLabel(visit)],
        ['의사', store.doctor(visit.doctor).name],
        ['진료', KINDS[kind].label],
        ['상태', esc(statusLabel(visit))],
        ['진료비', feeLabel(store, visit)],
        ['연락처', esc(visit.phone)],
        ['증상', esc(visit.memo || '적지 않음')],
        ['예약한 곳', visit.byDesk ? '접수대' : '온라인'],
        ...answerRows(visit),
    ];
    if (owner !== person) rows.push(['대신 예약하는 사람', esc(owner.name)]);
    const canCancel = status === 'booked' && !store.isClosed(visit.start);
    const cancel = `<h2>예약 취소</h2><form method="post" action="/desk/visits/${id}/cancel">
${input('이유', 'reason', '', 'required')}<button>예약 취소</button></form>`;
    const form = `<p>${link(`/visits/${id}/form`, '문진표 대신 쓰기')}</p>`;
    return `<h1>예약 내용</h1>${facts(rows)}
${KINDS[kind].needsForm && status === 'booked' ? form : ''}${actionButtons(clinic, visit)}${canCancel ? cancel : ''}`;
}
