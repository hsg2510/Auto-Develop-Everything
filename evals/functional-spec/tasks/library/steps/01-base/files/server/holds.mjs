import { label } from './clock.mjs';
import { isOpen } from './open-days.mjs';
import { Refusal } from './web.mjs';
import { titled } from './words.mjs';

const MOST = 3;
const LINE = 3;
const KEEP_DAYS = 3;

/** until이 0이면 기다리는 중이고, 날짜이면 그날까지 맡아 둔다. */
export class Holds {
    constructor({ store, shelf, fees, notices }) {
        Object.assign(this, { store, shelf, fees, notices });
    }
    of(user) {
        return this.store.holds.filter(({ member }) => member === user.id);
    }
    kept(user, book) {
        return this.shelf.holdsOf(book).find((one) => one.member === user.id && one.until > 0);
    }
    ready() {
        return this.store.holds
            .filter(({ until }) => until > 0)
            .toSorted((one, other) => one.until - other.until);
    }
    place(hold) {
        const waiting = this.store.holds.filter((one) => one.book === hold.book && one.until === 0);
        return waiting.indexOf(hold) + 1;
    }
    #keepUntil() {
        let day = this.store.today;
        for (let left = KEEP_DAYS; left > 0; left -= isOpen(day) ? 1 : 0) day += 1;
        return day;
    }
    #checkMember(user) {
        if (user.blockedUntil >= this.store.today)
            throw new Refusal(`${label(user.blockedUntil)}까지 빌릴 수 없습니다.`);
        if (user.fee >= 1000) throw new Refusal('연체료를 먼저 내세요.');
        const late = this.store.loans.some(
            (one) => one.member === user.id && this.fees.lateDays(one) > 0
        );
        if (late) throw new Refusal('늦은 책을 먼저 돌려주세요.');
        if (this.of(user).length >= MOST) throw new Refusal(`${MOST}권까지 예약할 수 있습니다.`);
    }
    add(user, id) {
        const book = this.store.book(id);
        const line = this.shelf.holdsOf(book);
        if (this.shelf.inside(book)) throw new Refusal('도서관 안에서만 보는 책입니다.');
        if (user.kid && book.adult) throw new Refusal('어른 회원만 빌릴 수 있는 책입니다.');
        if (this.shelf.loansOf(book).some(({ member }) => member === user.id))
            throw new Refusal('이미 빌린 책입니다.');
        if (line.some(({ member }) => member === user.id)) throw new Refusal('이미 예약했습니다.');
        if (this.shelf.free(book) > 0) throw new Refusal('지금 빌릴 수 있는 책입니다.');
        this.#checkMember(user);
        if (line.length >= LINE) throw new Refusal('기다리는 사람이 많아 예약할 수 없습니다.');
        this.store.holds.push({ id: this.store.id(), book: book.id, member: user.id, until: 0 });
    }
    /** 새로 들인 책을 희망한 회원 몫으로 맡아 둔다. */
    keepFor(member, book) {
        this.store.holds.push({
            id: this.store.id(),
            book: book.id,
            member,
            until: this.#keepUntil(),
        });
    }
    /** 남은 책이 있으면 먼저 기다린 사람부터 맡아 둔다. */
    serve(book) {
        while (this.shelf.free(book) > 0) {
            const first = this.shelf.holdsOf(book).find(({ until }) => until === 0);
            if (!first) return;
            first.until = this.#keepUntil();
            this.notices.tell(
                first.member,
                `${titled(book.title, '이', '가')} 돌아왔습니다. ${label(first.until)}까지 찾아가세요.`
            );
        }
    }
    taken(user, book) {
        const mine = this.shelf.holdsOf(book).find(({ member }) => member === user.id);
        if (mine) this.store.remove('holds', mine);
    }
    cancel(user, id) {
        const hold = this.of(user).find((one) => String(one.id) === id);
        if (!hold) throw new Refusal('없는 예약입니다.');
        this.stop(hold);
    }
    stop(hold) {
        this.store.remove('holds', hold);
        this.serve(this.store.book(hold.book));
    }
    find(id) {
        const hold = this.ready().find((one) => String(one.id) === id);
        if (!hold) throw new Refusal('맡아 둔 책이 아닙니다.');
        return hold;
    }
    /** 찾아가지 않은 예약을 취소하고 몇 건인지 돌려준다. */
    expire() {
        const gone = this.ready().filter(({ until }) => until < this.store.today);
        for (const hold of gone) {
            this.notices.tell(
                hold.member,
                `${titled(this.store.book(hold.book).title, '을', '를')} 찾아가지 않아 예약이 취소되었습니다.`
            );
            this.stop(hold);
        }
        return gone.length;
    }
    dropAll(book) {
        for (const hold of this.shelf.holdsOf(book)) {
            this.notices.tell(
                hold.member,
                `${titled(book.title, '이', '가')} 없어져 예약이 취소되었습니다.`
            );
            this.store.remove('holds', hold);
        }
    }
}
