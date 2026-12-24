import { RULES } from '../config/clinic.mjs';
import { isRestricted } from '../policy/limits.mjs';
import { Refusal } from '../web/refusal.mjs';

/** 찬 시간을 기다리는 사람들과, 자리가 났을 때 넘겨주는 일을 맡는다. */
export class Waiting {
    constructor({ store, timetable, events, now }) {
        Object.assign(this, { store, timetable, events, now });
        events.on('person.restricted', ({ person }) =>
            this.drop(({ patient }) => patient === person.id, '예약 제한')
        );
    }
    waitsOf(patients) {
        return this.store.waits
            .filter(({ patient }) => patients.includes(patient))
            .toSorted((one, other) => one.start - other.start || one.id - other.id);
    }
    /** 같은 의사, 같은 시각을 기다리는 사람 가운데 몇 번째인지. */
    position({ id, doctor, start }) {
        const ahead = this.store.waits.filter(
            (one) => one.doctor === doctor && one.start === start && one.id < id
        );
        return ahead.length + 1;
    }
    join(wanted) {
        const mine = this.store.waits.filter(({ patient }) => patient === wanted.patient);
        if (mine.some(({ doctor, start }) => doctor === wanted.doctor && start === wanted.start))
            throw new Refusal('이미 기다리고 있습니다.');
        if (mine.length >= RULES.waitsPerPerson)
            throw new Refusal('기다리는 예약은 세 건까지 할 수 있습니다.');
        this.store.waits.unshift({ ...wanted, id: this.store.nextId() });
    }
    leave(patients, id) {
        const wait = this.waitsOf(patients).find((one) => String(one.id) === id);
        if (!wait) throw new Refusal('기다리는 예약이 없습니다.', 404);
        this.#remove(wait);
    }
    #remove(wait) {
        this.store.waits = this.store.waits.filter((one) => one !== wait);
    }
    /** 조건에 맞는 기다림을 지우고 까닭을 알린다. */
    drop(matches, reason) {
        const dropped = this.store.waits.filter(matches);
        this.store.waits = this.store.waits.filter((one) => !dropped.includes(one));
        for (const wait of dropped) this.events.emit('wait.dropped', { wait, reason });
    }
    /** 지금 이 예약을 받을 수 있는 사람인지. 못 받아도 계속 기다린다. */
    #canTake({ patient, start, end }) {
        const booked = this.store
            .visitsOf(patient)
            .filter((one) => one.status === 'booked' && one.start > this.now());
        return (
            !isRestricted(this.store.person(patient)) &&
            booked.length < RULES.activeVisits &&
            booked.every((one) => one.start >= end || one.end <= start)
        );
    }
    /** 의사의 자리가 났을 때 기다리던 사람에게 준다. */
    fill(doctor) {
        for (const wait of this.store.waits) {
            const { start, end } = wait;
            if (wait.doctor !== doctor || start <= this.now()) continue;
            if (this.timetable.taken(doctor, start, end) || !this.#canTake(wait)) continue;
            this.#remove(wait);
            const visit = { ...wait, id: this.store.nextId(), status: 'booked', moves: 0 };
            this.store.visits.push(visit);
            this.events.emit('wait.filled', { visit });
        }
    }
}
