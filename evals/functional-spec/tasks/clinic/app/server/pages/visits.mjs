import { KINDS } from '../config/clinic.mjs';
import { canCancel, canMove, missedCount } from '../policy/limits.mjs';
import { formState } from '../policy/questionnaire.mjs';
import { statusLabel } from '../services/notices.mjs';
import { button, esc, facts, link, list } from '../web/html.mjs';
import { describeVisit, feeLabel, whenLabel } from './parts.mjs';

export function visitsPage(clinic, user) {
    const { store, booking, waiting, now } = clinic;
    const people = booking.peopleOf(user).map(({ id }) => id);
    const visits = store.visits.filter(({ patient }) => people.includes(patient));
    const line = (visit) =>
        `${link(`/visits/${visit.id}`, describeVisit(store, visit))} · ${esc(statusLabel(visit))}`;
    const isOpen = ({ status, start }) => status === 'booked' && start > now();
    const coming = visits.filter(isOpen).toSorted((one, other) => one.start - other.start);
    const past = visits
        .filter((one) => !isOpen(one))
        .toSorted((one, other) => other.start - one.start);
    const waits = waiting
        .waitsOf(people)
        .map(
            (wait) =>
                `${describeVisit(store, wait)} · 기다리는 순서 ${waiting.position(wait)}번째${button(`/waits/${wait.id}/leave`, '그만 기다리기')}`
        );
    return `<h1>내 예약</h1>${list(coming.map(line), '잡아 둔 예약이 없습니다.')}
<h2>기다리는 중</h2>${list(waits, '기다리는 예약이 없습니다.')}
<h2>지난 예약</h2>${list(past.map(line), '지난 예약이 없습니다.')}
<p>오지 않은 횟수: ${missedCount(user)}번</p>`;
}
export function visitPage({ store, now }, visit) {
    const { id, kind, status, guide, answers } = visit;
    const { needsForm } = KINDS[kind];
    const rows = [
        ['환자', esc(store.person(visit.patient).name)],
        ['시간', whenLabel(visit)],
        ['의사', store.doctor(visit.doctor).name],
        ['진료', KINDS[kind].label],
        ['상태', esc(statusLabel(visit))],
        [status === 'done' ? '진료비' : '예상 진료비', feeLabel(store, visit)],
        ['연락처', esc(visit.phone)],
        ['증상', esc(visit.memo || '적지 않음')],
        ['옮긴 횟수', `${visit.moves}번`],
    ];
    if (needsForm) rows.push(['문진표', answers ? '냄' : '아직 안 냄']);
    if (status === 'done') rows.push(['의사의 안내', esc(guide || '없음')]);
    const actions = [];
    if (needsForm && status === 'booked') {
        actions.push('<p>문진표를 내야 접수할 수 있습니다.</p>');
        actions.push(
            `<p>${link(`/visits/${id}/form`, answers ? '문진표 고치기' : '문진표 쓰기')}</p>`
        );
    }
    if (canMove(visit, now())) actions.push(`<p>${link(`/visits/${id}/move`, '예약 옮기기')}</p>`);
    if (canCancel(visit, now())) actions.push(button(`/visits/${id}/cancel`, '예약 취소'));
    return `<h1>예약 내용</h1>${facts(rows)}${actions.join('')}`;
}
/** 직원 화면에서 문진표의 답을 보여 준다. */
export function answerRows({ kind, answers }) {
    if (!KINDS[kind].needsForm) return [];
    if (!answers) return [['문진표', '아직 안 냄']];
    const allergy = answers.allergy === 'yes' ? `있음 (${esc(answers.allergyDetail)})` : '없음';
    const rows = [
        ['문진표', formState({ kind, answers })],
        ['알레르기', allergy],
        ['먹는 약', esc(answers.medicine || '없음')],
    ];
    if (answers.since) rows.push(['아픈 때', esc(answers.since)]);
    if (answers.temperature) rows.push(['체온', `${answers.temperature}도`]);
    return rows;
}
