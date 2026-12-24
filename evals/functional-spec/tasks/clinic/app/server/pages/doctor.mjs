import { KINDS } from '../config/clinic.mjs';
import { timeLabel } from '../clock.mjs';
import { describePerson } from '../data/store.mjs';
import { formState } from '../policy/questionnaire.mjs';
import { button, esc, facts, list, textarea } from '../web/html.mjs';
import { describeVisit } from './parts.mjs';
import { answerRows } from './visits.mjs';

function currentPart({ store, now }, visit) {
    if (!visit)
        return `<p>보고 있는 환자가 없습니다.</p>${button('/doctor/call', '다음 환자 부르기')}`;
    const person = store.person(visit.patient);
    const rows = [
        ['환자', esc(describePerson(person, now()))],
        ['진료', KINDS[visit.kind].label],
        ['증상', esc(visit.memo || '적지 않음')],
        ...answerRows(visit),
    ];
    const past = store
        .visitsOf(person.id)
        .filter(({ status }) => status === 'done')
        .toSorted((one, other) => other.start - one.start)
        .map((one) => `${describeVisit(store, one)} · ${esc(one.finding)}`);
    return `${facts(rows)}<h3>지난 소견</h3>${list(past, '지난 진료가 없습니다.')}
<form method="post" action="/doctor/finish">${textarea('소견', 'finding', '', 'required')}
${textarea('환자에게 줄 안내', 'guide')}<button>진료 끝</button></form>`;
}
export function doctorPage(clinic, user) {
    const { store, queue, now } = clinic;
    const line = queue.line(user.id).map((visit) => {
        const state = formState(visit);
        const late = visit.late ? ' · 늦게 옴' : '';
        return `${timeLabel(visit.start)} · ${esc(store.person(visit.patient).name)} · ${KINDS[visit.kind].label} · 문진표 ${state}${late}`;
    });
    const done = store
        .visitsOn(now())
        .filter(({ doctor, status }) => doctor === user.id && status === 'done')
        .map((one) => `${describeVisit(store, one)} · ${esc(one.finding)}`);
    return `<h1>내 진료</h1><h2>지금 보는 환자</h2>${currentPart(clinic, queue.current(user.id))}
<h2>기다리는 환자</h2>${list(line, '기다리는 환자가 없습니다.')}
<h2>오늘 끝난 진료</h2>${list(done, '끝난 진료가 없습니다.')}`;
}
