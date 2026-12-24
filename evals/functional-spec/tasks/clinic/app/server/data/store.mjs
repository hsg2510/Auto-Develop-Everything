import { ageOn, dateKey, dayAt, timeAt } from '../clock.mjs';
import { createDoctors, createPeople } from './people.mjs';
import { createClosings, createVisits, createWaits } from './visits.mjs';
import { Refusal } from '../web/refusal.mjs';

/** 메모리에 든 자료. 다시 띄우면 처음으로 돌아간다. */
export class Store {
    constructor() {
        this.people = createPeople();
        this.doctors = createDoctors();
        this.visits = createVisits(this.people);
        /** 새로 기다리는 사람을 맨 앞에 넣는다. */
        this.waits = createWaits();
        this.queues = { lee: [], park: [], choi: [] };
        this.daysOff = [
            { id: 1, target: 'all', date: '2026-10-03', part: 'all', reason: '개천절' },
            { id: 2, target: 'all', date: '2026-10-09', part: 'all', reason: '한글날' },
            { id: 3, target: 'all', date: '2026-11-13', part: 'all', reason: '개원기념일' },
        ];
        this.closings = createClosings(this.daysOff);
        this.notices = [];
        this.log = [];
        this.lastId = 1000;
        for (const visit of this.visits)
            if (visit.status === 'arrived') this.queues[visit.doctor].push(visit.id);
    }
    nextId() {
        this.lastId += 1;
        return this.lastId;
    }
    person(id) {
        return this.people.find((one) => one.id === id);
    }
    doctor(id) {
        const doctor = this.doctors.find((one) => one.id === id);
        if (!doctor) throw new Refusal('없는 의사입니다.', 404);
        return doctor;
    }
    visit(id) {
        const visit = this.visits.find((one) => String(one.id) === String(id));
        if (!visit) throw new Refusal('없는 예약입니다.', 404);
        return visit;
    }
    patients() {
        return this.people.filter(({ birth }) => birth !== undefined);
    }
    /** 이름의 일부나 연락처 뒤 네 자리로 찾는다. */
    find(words) {
        const wanted = words.trim();
        if (wanted.length < 2) throw new Refusal('두 글자 이상 적으세요.');
        return this.patients()
            .filter(({ name, phone }) => name.includes(wanted) || phone.slice(-4) === wanted)
            .toSorted((one, other) => one.name.localeCompare(other.name, 'ko'));
    }
    familyOf(id) {
        return this.people.filter((one) => one.guardian === id && !one.removed);
    }
    /** 가족은 스스로 들어올 수 없으므로 등록한 사람이 대신 본다. */
    ownerOf(id) {
        const person = this.person(id);
        return person.guardian ? this.person(person.guardian) : person;
    }
    visitsOf(patient) {
        return this.visits.filter((one) => one.patient === patient);
    }
    visitsOn(time) {
        const [from, to] = [dayAt(time), dayAt(time, 1)];
        return this.visits
            .filter(({ start }) => start >= from && start < to)
            .toSorted((one, other) => one.start - other.start || one.id - other.id);
    }
    isClosed(time) {
        const last = this.closings.at(-1);
        return last !== undefined && dayAt(time) <= timeAt(last.date);
    }
}
export function describePerson(person, now) {
    return `${person.name} (${dateKey(timeAt(person.birth))}, 만 ${ageOn(person.birth, now)}세)`;
}
