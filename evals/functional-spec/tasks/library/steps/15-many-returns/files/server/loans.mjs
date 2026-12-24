import { label } from './clock.mjs';
import { won } from './html.mjs';
import { openDayAfter } from './open-days.mjs';
import { LOAN_DAYS, LOANS, LOST, MORE_DAYS, MORE_TIMES } from './policy.mjs';
import { checkStanding } from './standing.mjs';
import { Refusal } from './web.mjs';
import { titled } from './words.mjs';

export class Loans {
    constructor({ store, shelf, fees, holds, notices }) {
        Object.assign(this, { store, shelf, fees, holds, notices });
    }
    of(user) {
        return this.store.loans
            .filter(({ member }) => member === user.id)
            .toSorted((one, other) => one.due - other.due);
    }
    past(user) {
        return this.store.past
            .filter(({ member }) => member === user.id)
            .toSorted((one, other) => other.back - one.back);
    }
    late(loan) {
        return this.fees.lateDays(loan) > 0;
    }
    #find(id) {
        const loan = this.store.loans.find((one) => String(one.id) === String(id));
        if (!loan) throw new Refusal('이미 돌려받은 책입니다.');
        return loan;
    }
    #checkBook(user, book) {
        if (this.shelf.inside(book)) throw new Refusal('도서관 안에서만 보는 책입니다.');
        if (user.kid && book.adult) throw new Refusal('어른 회원만 빌릴 수 있는 책입니다.');
        if (this.of(user).some((one) => one.book === book.id))
            throw new Refusal('이미 빌린 책입니다.');
        if (this.shelf.free(book) > 0 || this.holds.kept(user, book)) return;
        const kept = this.shelf.holdsOf(book).some(({ until }) => until > 0);
        throw new Refusal(kept ? '예약한 사람이 있습니다.' : '남은 책이 없습니다.');
    }
    #checkMember(user) {
        checkStanding(this.store, user);
        if (this.of(user).some((loan) => this.late(loan)))
            throw new Refusal('늦은 책을 먼저 돌려주세요.');
        const most = user.kid ? LOANS.kid : LOANS.adult;
        if (this.of(user).length >= most) throw new Refusal(`${most}권까지 빌릴 수 있습니다.`);
    }
    borrow(user, id) {
        const book = this.store.book(id);
        this.#checkBook(user, book);
        this.#checkMember(user);
        this.#give(user, book);
    }
    /** 창구에서 사서가 회원 이름으로 빌려 준다. */
    lendAtDesk(member, id) {
        const book = this.store.book(id);
        if (member.kid && book.adult) throw new Refusal('어른 회원만 빌릴 수 있는 책입니다.');
        if (this.of(member).some((one) => one.book === book.id))
            throw new Refusal('이미 빌린 책입니다.');
        if (this.shelf.free(book) === 0) throw new Refusal('남은 책이 없습니다.');
        this.#checkMember(member);
        const { due } = this.#give(member, book);
        this.notices.tell(
            member.id,
            `사서가 ${titled(book.title, '을', '를')} 대신 빌렸습니다. ${label(due)}까지 돌려주세요.`
        );
        return `${member.name} 회원에게 ${titled(book.title, '을', '를')} 빌려 주었습니다.`;
    }
    #give(user, book) {
        this.holds.taken(user, book);
        const { today } = this.store;
        const loan = {
            id: this.store.id(),
            book: book.id,
            member: user.id,
            from: today,
            due: openDayAfter(today, LOAN_DAYS),
            extended: 0,
            reminded: false,
        };
        this.store.loans.push(loan);
        return loan;
    }
    extend(user, id) {
        const loan = this.of(user).find((one) => String(one.id) === id);
        if (!loan) throw new Refusal('빌린 책이 아닙니다.');
        if (this.late(loan)) throw new Refusal('늦은 책은 기간을 늘릴 수 없습니다.');
        if (loan.extended >= MORE_TIMES)
            throw new Refusal(`기간은 ${MORE_TIMES}번까지 늘릴 수 있습니다.`);
        if (this.shelf.holdsOf(this.store.book(loan.book)).length > 0)
            throw new Refusal('예약한 사람이 있어 기간을 늘릴 수 없습니다.');
        loan.due = openDayAfter(loan.due, MORE_DAYS);
        loan.extended += 1;
        loan.reminded = false;
    }
    #finish(loan) {
        this.store.remove('loans', loan);
        this.store.returned = (this.store.returned ?? 0) + 1;
        if (!this.store.person(loan.member).keepHistory) return;
        this.store.past.push({
            id: loan.id,
            book: loan.book,
            member: loan.member,
            from: loan.from,
            back: this.store.today,
        });
    }
    takeBack(by, id) {
        const loan = this.#find(id);
        if (by.role === 'volunteer' && this.late(loan))
            throw new Refusal('늦은 책은 사서가 돌려받습니다.');
        this.fees.settle(loan);
        this.#finish(loan);
        this.holds.serve(this.store.book(loan.book));
    }
    /** 고른 책을 차례로 돌려받는다. 봉사자가 받을 수 없는 책은 건너뛴다. */
    takeBackMany(by, ids) {
        if (ids.length === 0) throw new Refusal('돌려받을 책을 고르세요.');
        const all = this.store.loans.filter(({ id }) => ids.includes(String(id)));
        const allowed = all.filter((loan) => by.role !== 'volunteer' || !this.late(loan));
        for (const { id } of allowed) this.takeBack(by, id);
        const left = all.length - allowed.length;
        return `${allowed.length}권을 돌려받았습니다.${left > 0 ? ` 늦은 책 ${left}권은 사서가 돌려받습니다.` : ''}`;
    }
    lose(by, id) {
        const loan = this.#find(id);
        const book = this.store.book(loan.book);
        const member = this.store.person(loan.member);
        this.#finish(loan);
        book.copies -= 1;
        member.fee += LOST;
        this.notices.tell(
            member.id,
            `${titled(book.title, '을', '를')} 잃어버린 값 ${won(LOST)}이 연체료에 더해졌습니다.`
        );
        this.store.write(by, `${member.name} 회원이 ${titled(book.title, '을', '를')} 잃어버림`);
        if (book.copies > 0) return;
        this.holds.dropAll(book);
        this.store.remove('books', book);
    }
    setHistory(user, keep) {
        user.keepHistory = keep;
        if (!keep) this.store.past = this.store.past.filter(({ member }) => member !== user.id);
    }
}
