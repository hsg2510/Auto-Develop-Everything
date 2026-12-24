import { createClinic } from '../server/clinic.mjs';
import { timeAt } from '../server/clock.mjs';

export const contact = { phone: '010-1234-5678', memo: '' };

/** 정한 시각의 의원을 연다. 정하지 않으면 11월 9일 오전 10시 10분이다. */
export function open(date = '2026-11-09', clock = '10:10') {
    const clinic = createClinic(() => timeAt(date, clock));
    const person = (id) => clinic.store.person(id);
    const pick = (patient, doctor, kind, day, time) => ({
        patient,
        doctor,
        kind,
        day: timeAt(day),
        start: timeAt(day, time),
    });
    const visitOf = (patient, day) =>
        clinic.store
            .visitsOf(patient)
            .find(({ start }) => start >= timeAt(day) && start < timeAt(day, '23:59'));
    return { ...clinic, person, pick, visitOf };
}
