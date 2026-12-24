import { STATUS } from '../config/clinic.mjs';
import { dayLabel, timeLabel } from '../clock.mjs';

/** 앱 안의 알림. 가족에 관한 알림은 등록한 사람이 받는다. */
export class Notices {
    constructor(store, events) {
        this.store = store;
        events.on('wait.filled', ({ visit }) => this.#tell(visit, '기다리던 예약이 잡혔습니다.'));
        events.on('visit.bookedByDesk', ({ visit }) =>
            this.#tell(visit, '접수대에서 예약했습니다.')
        );
        events.on('visit.cancelledByDesk', ({ visit }) =>
            this.#tell(visit, `의원에서 예약을 취소했습니다. 이유: ${visit.cancelReason}`)
        );
        events.on('wait.dropped', ({ wait, reason }) =>
            this.#tell(wait, `기다리던 예약을 지웠습니다. 이유: ${reason}`)
        );
        events.on('person.released', ({ person }) =>
            this.#add(person.id, '예약 제한이 풀렸습니다.')
        );
    }
    #tell({ patient, doctor, start }, message) {
        const who = this.store.person(patient).name;
        const when = `${dayLabel(start)} ${timeLabel(start)}`;
        this.#add(patient, `${who} · ${when} · ${this.store.doctor(doctor).name} · ${message}`);
    }
    #add(patient, text) {
        const { id: owner } = this.store.ownerOf(patient);
        this.store.notices.unshift({ owner, text, read: false });
    }
    unread(user) {
        return this.store.notices.filter(({ owner, read }) => owner === user.id && !read).length;
    }
    /** 보여 줄 알림을 꺼내고 모두 읽은 것으로 바꾼다. */
    open(user) {
        const mine = this.store.notices.filter(({ owner }) => owner === user.id);
        const shown = mine.map(({ text, read }) => ({ text, isNew: !read }));
        for (const notice of mine) notice.read = true;
        return shown;
    }
}
export function statusLabel({ status, cancelReason }) {
    return cancelReason ? `${STATUS[status]} (${cancelReason})` : STATUS[status];
}
