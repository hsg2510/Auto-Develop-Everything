import { RULES } from '../config/clinic.mjs';
import { dateKey, dayAt, MINUTE } from '../clock.mjs';
import { arrivalRefusal } from '../policy/questionnaire.mjs';
import { isRestricted } from '../policy/limits.mjs';
import { Refusal } from '../web/refusal.mjs';

/** 접수대가 고를 수 있는 일. `from`은 누를 수 있는 상태고, `past`면 지난 날에도 할 수 있다. */
export const RECEPTION_ACTIONS = {
    arrive: { label: '도착', from: ['booked', 'missed'] },
    miss: { label: '오지 않음', from: ['booked'], past: true },
    undo: { label: '도착 취소', from: ['arrived'] },
    excuse: { label: '취소로 바꾸기', from: ['missed'], past: true },
};

/** 예약한 사람이 왔는지 접수대가 표시한다. */
export class Reception {
    constructor({ store, queue, events, now }) {
        Object.assign(this, { store, queue, events, now });
    }
    #isLate({ start }) {
        return this.now() - start >= RULES.lateMinutes * MINUTE;
    }
    /** 지금 누를 수 있는 일들. 앞으로 올 날과 마감한 날의 예약은 바꿀 수 없다. */
    actionsFor(visit) {
        const [day, today] = [dayAt(visit.start), dayAt(this.now())];
        if (day > today || this.store.isClosed(day)) return [];
        return Object.keys(RECEPTION_ACTIONS).filter((action) => {
            const { from, past } = RECEPTION_ACTIONS[action];
            if (!from.includes(visit.status) || (day < today && !past)) return false;
            return action !== 'miss' || this.#isLate(visit);
        });
    }
    act(id, action) {
        const visit = this.store.visit(id);
        if (!this.actionsFor(visit).includes(action)) throw new Refusal('지금은 바꿀 수 없습니다.');
        switch (action) {
            case 'arrive': {
                this.#arrive(visit);
                break;
            }
            case 'miss': {
                this.#miss(visit);
                break;
            }
            case 'excuse': {
                this.#excuse(visit);
                break;
            }
            default: {
                this.queue.remove(visit);
                visit.status = 'booked';
            }
        }
    }
    #arrive(visit) {
        const refusal = arrivalRefusal(visit);
        if (refusal) throw new Refusal(refusal);
        if (visit.status === 'missed') this.#forget(visit);
        visit.status = 'arrived';
        this.queue.join(visit);
    }
    /** 미리 연락했던 사람을 바로잡는다. */
    #excuse(visit) {
        this.#forget(visit);
        Object.assign(visit, { status: 'cancelled', cancelReason: '미리 연락함' });
    }
    #forget(visit) {
        const person = this.store.person(visit.patient);
        person.misses = person.misses.filter((miss) => miss.visit !== visit.id);
    }
    #miss(visit) {
        const person = this.store.person(visit.patient);
        visit.status = 'missed';
        person.misses.push({ date: dateKey(visit.start), visit: visit.id });
        if (isRestricted(person)) this.events.emit('person.restricted', { person });
    }
    restricted() {
        return this.store.patients().filter((person) => isRestricted(person));
    }
    release(actor, id, journal) {
        const person = this.restricted().find((one) => one.id === id);
        if (!person) throw new Refusal('제한된 사람이 아닙니다.');
        person.misses = [];
        journal.write(actor, 'release', person.name);
        this.events.emit('person.released', { person });
    }
}
