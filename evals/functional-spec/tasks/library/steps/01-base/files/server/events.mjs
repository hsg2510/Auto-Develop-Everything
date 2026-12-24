import { Refusal } from './web.mjs';

/** 도서관 행사. 자리가 차면 차례를 기다린다. */
export class Events {
    constructor({ store, notices }) {
        Object.assign(this, { store, notices });
        this.all = [
            {
                id: 'night',
                title: '그림책 읽는 밤',
                day: store.today + 10,
                seats: 2,
                people: ['dodam'],
            },
            { id: 'mark', title: '책갈피 만들기', day: store.today + 17, seats: 8, people: [] },
        ];
    }
    #find(id) {
        const event = this.all.find((one) => one.id === id);
        if (!event) throw new Refusal('없는 행사입니다', 404);
        return event;
    }
    standing(user, event) {
        const at = event.people.indexOf(user.id);
        if (at === -1) return '';
        return at < event.seats ? '신청함' : `${at - event.seats + 1}번째로 기다리는 중`;
    }
    join(user, id) {
        const event = this.#find(id);
        if (event.people.includes(user.id)) throw new Refusal('이미 신청했습니다.');
        event.people.push(user.id);
    }
    leave(user, id) {
        const event = this.#find(id);
        const at = event.people.indexOf(user.id);
        if (at === -1) throw new Refusal('신청하지 않은 행사입니다.');
        event.people.splice(at, 1);
        const next = event.people[event.seats - 1];
        if (at < event.seats && next)
            this.notices.tell(next, `‘${event.title}’에 자리가 나서 신청되었습니다.`);
    }
    count() {
        return this.all.reduce((sum, { people }) => sum + people.length, 0);
    }
}
