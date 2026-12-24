import { CLINIC, KINDS, RULES } from '../config/clinic.mjs';
import { dayAt, MINUTE } from '../clock.mjs';
import { canCancel, canMove, isRestricted, keepsAnswers } from '../policy/limits.mjs';
import { kindRefusal } from '../policy/eligibility.mjs';
import { Refusal } from '../web/refusal.mjs';

const PHONE = /^010-\d{4}-\d{4}$/u;

function readContact(form) {
    const phone = (form.phone ?? '').trim();
    const memo = (form.memo ?? '').trim();
    if (!PHONE.test(phone)) throw new Refusal('연락처는 010-0000-0000 모양으로 적으세요.');
    if (memo.length > 200) throw new Refusal('증상은 200자까지 적을 수 있습니다.');
    return { phone, memo };
}

/** 예약을 잡고, 옮기고, 취소한다. */
export class Booking {
    constructor({ store, timetable, waiting, events, journal, now }) {
        Object.assign(this, { store, timetable, waiting, events, journal, now });
    }
    /** 이 사람이 온라인으로 예약해 줄 수 있는 사람들. */
    peopleOf(user) {
        return [user, ...this.store.familyOf(user.id)];
    }
    /** 오늘부터 고를 수 있는 날들. */
    days() {
        return Array.from({ length: RULES.daysAhead }, (_none, offset) =>
            dayAt(this.now(), offset)
        );
    }
    slots({ doctor, day, kind, byDesk = false, except }) {
        if (!this.days().includes(day)) throw new Refusal('예약을 여는 기간이 아닙니다.');
        if (!(kind in KINDS)) throw new Refusal('진료 종류를 고르세요.');
        const after = this.now() + (byDesk ? 0 : RULES.leadMinutes * MINUTE);
        return this.timetable.slots({ doctor, day, kind, after, except });
    }
    active(patient) {
        return this.store
            .visitsOf(patient)
            .filter(({ status, start }) => status === 'booked' && start > this.now());
    }
    #slotOf(choice) {
        const slot = this.slots(choice).find(({ start }) => start === choice.start);
        if (!slot) throw new Refusal('고를 수 없는 시간입니다.');
        return slot;
    }
    #checkKind(person, { doctor, kind, start }) {
        const reason = kindRefusal({
            person,
            visits: this.store.visitsOf(person.id),
            doctor: this.store.doctor(doctor),
            kind,
            start,
        });
        if (reason) throw new Refusal(reason);
    }
    #checkOverlap(person, { start, end }) {
        if (this.active(person.id).some((one) => one.start < end && one.end > start))
            throw new Refusal('같은 시간에 다른 예약이 있습니다.');
    }
    /** 환자가 온라인으로 잡는다. 찬 시간이면 기다리게 하고 undefined를 준다. */
    book(user, choice, form) {
        const person = this.peopleOf(user).find(({ id }) => id === choice.patient);
        if (!person) throw new Refusal('등록한 가족만 대신 예약할 수 있습니다.', 403);
        const contact = readContact(form);
        const slot = this.#slotOf(choice);
        if (isRestricted(user) || isRestricted(person))
            throw new Refusal(
                `세 번 오지 않아 온라인으로 예약할 수 없습니다. ${CLINIC.phone}로 전화하세요.`
            );
        this.#checkKind(person, choice);
        if (this.active(person.id).length >= RULES.activeVisits)
            throw new Refusal('예약은 두 건까지 할 수 있습니다.');
        this.#checkOverlap(person, slot);
        const { doctor, kind } = choice;
        const { start, end, free } = slot;
        const wanted = { patient: person.id, doctor, kind, start, end, ...contact };
        if (free) return this.add(wanted);
        this.waiting.join(wanted);
        return;
    }
    /** 전화나 창구로 온 사람을 접수대가 대신 잡는다. */
    bookByDesk(choice, form) {
        const person = this.store.person(choice.patient);
        if (!person?.birth) throw new Refusal('환자를 고르세요.');
        const contact = readContact(form);
        const slot = this.#slotOf({ ...choice, byDesk: true });
        if (!slot.free) throw new Refusal('이미 찬 시간입니다.');
        this.#checkKind(person, choice);
        this.#checkOverlap(person, slot);
        const { doctor, kind } = choice;
        const { start, end } = slot;
        const visit = this.add({
            patient: person.id,
            doctor,
            kind,
            start,
            end,
            ...contact,
            byDesk: true,
        });
        this.events.emit('visit.bookedByDesk', { visit });
        return visit;
    }
    add(wanted) {
        const visit = { ...wanted, id: this.store.nextId(), status: 'booked', moves: 0 };
        this.store.visits.push(visit);
        return visit;
    }
    /** 이 사람이 다룰 수 있는 예약인지 보고 준다. */
    ownVisit(user, id) {
        const visit = this.store.visit(id);
        if (this.store.ownerOf(visit.patient).id !== user.id)
            throw new Refusal('볼 수 없는 예약입니다.', 403);
        return visit;
    }
    cancel(user, id) {
        const visit = this.ownVisit(user, id);
        if (!canCancel(visit, this.now()))
            throw new Refusal('취소할 수 있는 때가 지났습니다. 접수대로 전화하세요.');
        visit.status = 'cancelled';
        this.waiting.fill(visit.doctor);
    }
    cancelByDesk(actor, id, reason) {
        const visit = this.store.visit(id);
        const why = (reason ?? '').trim();
        if (visit.status !== 'booked' || this.store.isClosed(visit.start))
            throw new Refusal('취소할 수 없는 예약입니다.');
        if (why === '') throw new Refusal('취소하는 이유를 적으세요.');
        Object.assign(visit, { status: 'cancelled', cancelReason: why });
        this.journal.write(actor, 'cancel', `${this.store.person(visit.patient).name} · ${why}`);
        this.events.emit('visit.cancelledByDesk', { visit });
        this.waiting.fill(visit.doctor);
    }
    /** 의사와 진료는 그대로 두고 날짜와 시간만 바꾼다. */
    move(user, id, { day, start }) {
        const visit = this.ownVisit(user, id);
        if (!canMove(visit, this.now())) throw new Refusal('옮길 수 없는 예약입니다.');
        const { doctor, kind, patient } = visit;
        const slot = this.#slotOf({ doctor, kind, day, start, except: visit.id });
        if (!slot.free) throw new Refusal('이미 찬 시간으로는 옮길 수 없습니다.');
        if (start === visit.start) throw new Refusal('지금과 다른 시간을 고르세요.');
        const others = this.active(patient).filter((one) => one !== visit);
        if (others.some((one) => one.start < slot.end && one.end > slot.start))
            throw new Refusal('같은 시간에 다른 예약이 있습니다.');
        if (!keepsAnswers(visit, start)) delete visit.answers;
        Object.assign(visit, { start: slot.start, end: slot.end, moves: visit.moves + 1 });
    }
}
