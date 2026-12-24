import { firstDay } from './clock.mjs';
import { Refusal } from './web.mjs';
import { books } from './seeds/books.mjs';
import { people } from './seeds/people.mjs';
import { records } from './seeds/records.mjs';

/** 다시 띄우면 처음 자료로 돌아간다. */
export class Store {
    #next = 101;
    constructor() {
        this.today = firstDay();
        this.people = people();
        this.books = books(this.today);
        Object.assign(this, records(this.today));
    }
    id() {
        return this.#next++;
    }
    person(id) {
        return this.people.find((one) => one.id === id);
    }
    member(id) {
        const found = this.person(id);
        if (found?.role !== 'member') throw new Refusal('없는 회원입니다', 404);
        return found;
    }
    members() {
        return this.people.filter(({ role }) => role === 'member');
    }
    book(id) {
        const found = this.books.find((one) => String(one.id) === String(id));
        if (!found) throw new Refusal('없는 책입니다', 404);
        return found;
    }
    remove(kind, item) {
        this[kind] = this[kind].filter((one) => one !== item);
    }
    /** 사서가 회원의 기록을 직접 바꾼 일을 남긴다. */
    write(by, text) {
        this.log.unshift({ at: this.today, by: by.name, text });
    }
}
