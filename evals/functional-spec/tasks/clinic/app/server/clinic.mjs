import { dayAt, HALF_HOUR, MINUTE } from './clock.mjs';
import { Refusal } from './web.mjs';

export const DAYS = 7;
const OPEN = 9 * 60;
const CLOSE = 18 * 60;
const LUNCH = [12 * 60, 13 * 60];
export const ACTIVE_LIMIT = 2;
export const MISSED_LIMIT = 3;
export const STATUS = {
    booked: '예약됨',
    arrived: '도착',
    done: '진료 끝',
    missed: '오지 않음',
    cancelled: '취소됨',
};
/** 처음 온 사람은 한 시간, 다시 온 사람은 30분 동안 본다. */
export const KINDS = { first: { label: '초진', slots: 2 }, again: { label: '재진', slots: 1 } };

function crossesLunch(day, start, end) {
    const [from, to] = LUNCH.map((minutes) => day + minutes * MINUTE);
    return start < to && end > from;
}

export class Clinic {
    constructor(data, now = () => Date.now()) {
        this.data = data;
        this.now = now;
    }
    person(id) {
        return this.data.people.find((one) => one.id === id);
    }
    doctor(id) {
        const doctor = this.data.doctors.find((one) => one.id === id);
        if (!doctor) throw new Refusal('없는 의사입니다', 404);
        return doctor;
    }
    #taken(doctor, start, end) {
        return this.data.visits.some(
            (one) =>
                one.doctor === doctor &&
                one.status !== 'cancelled' &&
                one.start < end &&
                one.end > start
        );
    }
    /** 하루의 시간표. 점심과 문 닫는 시간에 걸치는 자리는 아예 넣지 않는다. */
    slots(doctor, offset, kind) {
        const day = dayAt(this.now(), offset);
        const length = KINDS[kind].slots * HALF_HOUR;
        const all = [];
        for (let minutes = OPEN; minutes < CLOSE; minutes += 30) {
            const start = day + minutes * MINUTE;
            const end = start + length;
            if (end > day + CLOSE * MINUTE || crossesLunch(day, start, end)) continue;
            if (start <= this.now()) continue;
            all.push({ start, end, free: !this.#taken(doctor, start, end) });
        }
        return all;
    }
    active(user) {
        return this.data.visits.filter(
            ({ patient, status }) => patient === user.id && status === 'booked'
        );
    }
    #check(user, start, end) {
        if (user.missed >= MISSED_LIMIT)
            throw new Refusal('세 번 오지 않아 예약할 수 없습니다. 접수대에 문의하세요.');
        const active = this.active(user);
        if (active.length >= ACTIVE_LIMIT) throw new Refusal('예약은 두 건까지 할 수 있습니다.');
        if (active.some((one) => one.start < end && one.end > start))
            throw new Refusal('같은 시간에 다른 예약이 있습니다.');
    }
    #contact(form) {
        const phone = (form.phone ?? '').trim();
        const memo = (form.memo ?? '').trim();
        // TODO: 연락처 모양 검사. 급해서 일단 비었는지만 본다.
        if (phone === '') throw new Refusal('연락처를 적으세요.');
        if (memo.length > 200) throw new RangeError('memo');
        return { phone, memo };
    }
    book(user, { doctor, offset, kind, start }, form) {
        this.doctor(doctor);
        const contact = this.#contact(form);
        const slot = this.slots(doctor, offset, kind).find((one) => one.start === start);
        if (!slot) throw new Refusal('고를 수 없는 시간입니다.');
        this.#check(user, slot.start, slot.end);
        const { id, name } = user;
        const wanted = { patient: id, name, doctor, kind, start, end: slot.end, ...contact };
        if (slot.free) return this.#add(wanted);
        if (this.data.waits.some((one) => one.patient === id && one.doctor === doctor && one.start === start))
            throw new Refusal('이미 기다리고 있습니다.');
        this.data.waits.push(wanted);
        return undefined;
    }
    #add(wanted) {
        const visit = { ...wanted, id: this.data.next++, status: 'booked' };
        this.data.visits.push(visit);
        return visit;
    }
    visits(user) {
        return this.data.visits.filter(({ patient }) => patient === user.id);
    }
    waits(user) {
        return this.data.waits.filter(({ patient }) => patient === user.id);
    }
    cancellable(user, visit) {
        return visit.patient === user.id && visit.status === 'booked' && visit.start > this.now();
    }
    cancel(user, id) {
        const visit = this.data.visits.find((one) => String(one.id) === id);
        if (!visit || !this.cancellable(user, visit)) throw new Refusal('취소할 수 없는 예약입니다.');
        visit.status = 'cancelled';
        this.#fill(visit);
    }
    /** 빈자리가 나면 기다리던 사람에게 준다. */
    #fill({ doctor }) {
        for (const wanted of this.data.waits.toReversed()) {
            if (wanted.doctor !== doctor || this.#taken(doctor, wanted.start, wanted.end)) continue;
            this.data.waits = this.data.waits.filter((one) => one !== wanted);
            this.#add(wanted);
        }
    }
    leave(user, index) {
        const wanted = this.waits(user)[index];
        this.data.waits = this.data.waits.filter((one) => one !== wanted);
    }

    today() {
        const [from, to] = [dayAt(this.now(), 0), dayAt(this.now(), 1)];
        return this.data.visits
            .filter(({ start, status }) => start >= from && start < to && status !== 'cancelled')
            .toSorted((one, other) => one.start - other.start);
    }
    /** 접수대가 바꿀 수 있는 다음 상태. */
    static next = { booked: ['arrived', 'missed'], arrived: ['done'] };
    mark(user, id, status) {
        if (user.role !== 'desk') throw new Refusal('접수대만 바꿀 수 있습니다.', 403);
        const visit = this.data.visits.find((one) => String(one.id) === id);
        if (!visit || !Clinic.next[visit.status]?.includes(status))
            throw new Refusal('바꿀 수 없는 상태입니다.');
        visit.status = status;
        if (status === 'missed') this.person(visit.patient).missed += 1;
    }
    blocked() {
        return this.data.people.filter(({ missed }) => missed >= MISSED_LIMIT);
    }
    forgive(user, id) {
        if (user.role !== 'desk') throw new Refusal('접수대만 바꿀 수 있습니다.', 403);
        this.person(id).missed = 0;
    }
}
