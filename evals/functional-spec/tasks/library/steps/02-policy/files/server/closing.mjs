import { label } from './clock.mjs';
import { nextOpen } from './open-days.mjs';
import { REMIND_DAYS } from './policy.mjs';
import { titled } from './words.mjs';

/** 하루를 마감하고 다음 여는 날로 넘어간다. */
export class Closing {
    constructor({ store, holds, rooms, notices }) {
        Object.assign(this, { store, holds, rooms, notices });
    }
    next() {
        return nextOpen(this.store.today);
    }
    #remind() {
        for (const loan of this.store.loans) {
            const left = loan.due - this.store.today;
            const member = this.store.person(loan.member);
            if (loan.reminded || !member.remind || left < 0 || left > REMIND_DAYS) continue;
            loan.reminded = true;
            this.notices.tell(
                member.id,
                `${titled(this.store.book(loan.book).title, '을', '를')} ${label(loan.due)}까지 돌려주세요.`
            );
        }
    }
    run() {
        this.rooms.closeDay();
        this.store.today = this.next();
        this.store.returned = 0;
        const expired = this.holds.expire();
        this.#remind();
        return `${label(this.store.today)}이 되었습니다. 찾아가지 않은 예약 ${expired}건을 취소했습니다.`;
    }
}
