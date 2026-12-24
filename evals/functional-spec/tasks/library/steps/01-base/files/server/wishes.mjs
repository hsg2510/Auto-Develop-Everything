import { monthOf } from './clock.mjs';
import { Refusal } from './web.mjs';
import { titled } from './words.mjs';

export const A_MONTH = 2;

/** 희망 도서 신청 */
export class Wishes {
    constructor({ store, shelf, holds, notices }) {
        Object.assign(this, { store, shelf, holds, notices });
    }
    of(user) {
        return this.store.wishes.filter(({ member }) => member === user.id).toReversed();
    }
    waiting() {
        return this.store.wishes.filter(({ state }) => state === 'open');
    }
    ask(user, title, author) {
        if (title.trim() === '' || author.trim() === '')
            throw new Refusal('제목과 지은이를 모두 적으세요.');
        if (this.shelf.owns(title)) throw new Refusal('이미 있는 책입니다.');
        const month = monthOf(this.store.today);
        const asked = this.of(user).filter(
            ({ at, state }) => monthOf(at) === month && state !== 'refused'
        );
        if (asked.length >= A_MONTH)
            throw new Refusal(`한 달에 ${A_MONTH}권까지 신청할 수 있습니다.`);
        this.store.wishes.push({
            id: this.store.id(),
            member: user.id,
            title: title.trim(),
            author: author.trim(),
            at: this.store.today,
            state: 'open',
            reason: '',
        });
    }
    #find(id) {
        const wish = this.waiting().find((one) => String(one.id) === id);
        if (!wish) throw new Refusal('이미 처리한 신청입니다.');
        return wish;
    }
    /** 책을 들이고 신청한 회원 몫으로 맡아 둔다. */
    accept(id, kind) {
        const wish = this.#find(id);
        wish.state = 'bought';
        const book = this.shelf.add(wish.title, wish.author, kind);
        this.holds.keepFor(wish.member, book);
        this.notices.tell(
            wish.member,
            `신청한 ${titled(wish.title, '을', '를')} 들여놓았습니다. 찾아가세요.`
        );
    }
    refuse(id, reason) {
        const wish = this.#find(id);
        if (reason.trim() === '') throw new Refusal('까닭을 적으세요.');
        Object.assign(wish, { state: 'refused', reason: reason.trim() });
        this.notices.tell(
            wish.member,
            `신청한 ${titled(wish.title, '을', '를')} 들여놓지 않기로 했습니다.`
        );
    }
}
