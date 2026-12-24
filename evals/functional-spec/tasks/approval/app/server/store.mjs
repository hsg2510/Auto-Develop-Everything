import { today } from './clock.mjs';

/** 결재에서 일어난 일을 알림처럼 뒤따르는 일에 전한다. */
class Events {
    #listeners = new Map();

    on(name, listener) {
        const known = this.#listeners.get(name) ?? [];
        this.#listeners.set(name, [...known, listener]);
    }
    emit(name, detail) {
        for (const listener of this.#listeners.get(name) ?? []) listener(detail);
    }
}

/** 메모리에 있는 자료. 다시 띄우면 처음 자료로 돌아간다. */
export class Store {
    constructor(seed) {
        this.people = seed.people;
        this.requests = seed.requests;
        this.absences = seed.absences;
        this.budgets = seed.budgets;
        this.policy = seed.policy;
        this.closedThrough = seed.closedThrough;
        this.notices = seed.notices;
        this.audit = seed.audit;
        this.events = new Events();
        this.last = 1000;
    }
    /** 새로 만드는 것의 번호이자 먼저 일어난 일을 가리는 순서. */
    next() {
        this.last += 1;
        return this.last;
    }
    person(id) {
        return this.people.find((one) => one.id === id);
    }
    leadOf(team) {
        return this.people.find((one) => one.role === 'lead' && one.team === team);
    }
    headOf(division) {
        return this.people.find((one) => one.role === 'head' && one.division === division);
    }
    chief() {
        return this.people.find((one) => one.role === 'chief');
    }
    request(id) {
        return this.requests.find((one) => String(one.id) === String(id));
    }
    ownerOf(request) {
        return this.person(request.owner);
    }
    /** 감사 이력에 한 줄을 남긴다. */
    record(user, what, { request, why = '' } = {}) {
        const entry = { id: this.next(), on: today, who: user.id, what, why };
        if (request) Object.assign(entry, { request: request.id, title: request.title });
        this.audit.push(entry);
    }
}
/**
 * 신청의 처리 기록과 감사 이력에 함께 남긴다.
 * version은 화면을 연 뒤에 신청이 바뀌었는지 가리는 데 쓴다.
 */
export function note(store, request, user, what, { why = '', instead, decision = false } = {}) {
    const text = instead ? `${what} (${instead.name} 대신)` : what;
    request.version += 1;
    request.log.push({ on: today, who: user.id, what: text, why, decision });
    store.record(user, text, { request, why });
}
