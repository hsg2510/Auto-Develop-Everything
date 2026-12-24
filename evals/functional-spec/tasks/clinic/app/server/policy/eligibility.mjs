import { KINDS, RULES } from '../config/clinic.mjs';
import { ageOn, daysBetween } from '../clock.mjs';

const CONSULTING = new Set(['first', 'again']);

function consulted(visits, start, days, doctor) {
    return visits.some(
        (visit) =>
            visit.status === 'done' &&
            CONSULTING.has(visit.kind) &&
            (doctor === undefined || visit.doctor === doctor) &&
            daysBetween(visit.start, start) <= days
    );
}
function hasNearShot(visits, start) {
    return visits.some(
        (visit) =>
            visit.kind === 'shot' &&
            visit.status !== 'cancelled' &&
            visit.status !== 'missed' &&
            Math.abs(daysBetween(visit.start, start)) < RULES.shotGapDays
    );
}
/** 이 사람이 이 진료를 받을 수 없는 이유. 받을 수 있으면 undefined. */
export function kindRefusal({ person, visits, doctor, kind, start }) {
    if (ageOn(person.birth, start) < RULES.childAge && !doctor.children)
        return '만 13세 미만은 소아청소년과로 예약하세요.';
    if (!doctor.kinds.includes(kind))
        return `${doctor.name}은 ${KINDS[kind].label} 예약을 받지 않습니다.`;
    const known = consulted(visits, start, RULES.againDays, doctor.id);
    if (kind === 'again' && !known)
        return '90일 안에 이 의사에게 진료받은 적이 없습니다. 초진으로 예약하세요.';
    if (kind === 'first' && known)
        return '90일 안에 이 의사에게 진료받았습니다. 재진으로 예약하세요.';
    if (kind === 'test' && !consulted(visits, start, RULES.testDays))
        return '검사는 30일 안에 진료를 받은 분만 예약할 수 있습니다.';
    if (kind === 'shot' && hasNearShot(visits, start)) return '접종은 14일 이상 띄워야 합니다.';
    return;
}
