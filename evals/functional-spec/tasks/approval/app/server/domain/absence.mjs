import { addDays, daysBetween, isDate, today } from '../clock.mjs';
import { Refusal } from '../web/refusal.mjs';
import { takesDeputy } from './people.mjs';

const MAX_DAYS = 30;

export function absenceState({ from, to }) {
    if (to < today) return '지남';
    return from > today ? '예정' : '부재 중';
}
export function currentAbsence(store, person) {
    return store.absences.find((one) => one.who === person.id && absenceState(one) === '부재 중');
}
/** 팀장은 다른 팀장에게, 본부장은 다른 본부장이나 자기 본부의 팀장에게 맡긴다. */
export function deputyChoices(store, user) {
    return store.people.filter((one) => {
        if (one.id === user.id) return false;
        if (one.role === user.role) return true;
        return user.role === 'head' && one.role === 'lead' && one.division === user.division;
    });
}
function overlapping(store, period, test) {
    return store.absences.find(
        (one) => test(one) && one.from <= period.to && period.from <= one.to
    );
}
export function addAbsence(store, user, { from, to, deputy = '' }) {
    if (!takesDeputy(user)) throw new Refusal('팀장과 본부장만 등록할 수 있습니다.', 403);
    if (!isDate(from) || !isDate(to)) throw new Refusal('시작하는 날과 끝나는 날을 적으세요.');
    if (from < today) throw new Refusal('지난 날부터 비울 수 없습니다.');
    if (to < from) throw new Refusal('끝나는 날이 시작하는 날보다 빠릅니다.');
    if (daysBetween(from, to) >= MAX_DAYS) throw new Refusal('한 번에 30일까지 비울 수 있습니다.');
    const period = { from, to };
    if (overlapping(store, period, (one) => one.who === user.id))
        throw new Refusal('이미 등록한 부재와 겹칩니다.');
    const served = overlapping(store, period, (one) => one.deputy === user.id);
    if (served)
        throw new Refusal(`그 기간에는 ${store.person(served.who).name} 님의 대리인입니다.`);
    if (deputy && !deputyChoices(store, user).some(({ id }) => id === deputy))
        throw new Refusal('대리인으로 고를 수 없는 사람입니다.');
    if (deputy && overlapping(store, period, (one) => one.who === deputy))
        throw new Refusal('대리인도 그 기간에 자리를 비웁니다.');
    store.absences.push({ id: store.next(), who: user.id, from, to, deputy: deputy || undefined });
    store.record(user, '부재 등록', { why: `${from}부터 ${to}까지` });
}
/** 시작하기 전이면 지우고, 비우는 중이면 어제로 끝낸다. */
export function endAbsence(store, user, id) {
    const found = store.absences.find((one) => String(one.id) === id && one.who === user.id);
    if (!found || absenceState(found) === '지남') throw new Refusal('끝낼 수 없는 부재입니다.');
    if (found.from >= today) store.absences = store.absences.filter((one) => one !== found);
    else found.to = addDays(today, -1);
    store.record(user, '부재 끝내기');
}
