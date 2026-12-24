import { won } from './html.mjs';
import { Refusal } from './web.mjs';

const PER_DAY = 100;
const MOST = 2000;
export const LOST = 10_000;

/** 늦은 날과 연체료 */
export class Fees {
    constructor(store) {
        this.store = store;
    }
    lateDays(loan) {
        return Math.max(0, this.store.today - loan.due);
    }
    /** 지금 돌려주면 낼 돈 */
    feeOf(loan) {
        if (this.store.person(loan.member).kid) return 0;
        return Math.min(this.lateDays(loan) * PER_DAY, MOST);
    }
    /** 돌아온 책의 늦은 값을 회원에게 적는다. */
    settle(loan) {
        const member = this.store.person(loan.member);
        const late = this.lateDays(loan);
        if (late === 0) return;
        if (member.kid)
            member.blockedUntil = Math.max(member.blockedUntil, this.store.today + late);
        else member.fee += this.feeOf(loan);
    }
    pay(member, text) {
        const amount = Number(text);
        if (!Number.isInteger(amount) || amount <= 0 || amount % 100 !== 0)
            throw new Refusal('100원 단위로 적으세요.');
        if (amount > member.fee) throw new Refusal(`낼 돈은 ${won(member.fee)}입니다.`);
        member.fee -= amount;
        return amount;
    }
    forgive(by, member, reason) {
        if (member.fee === 0) throw new Refusal('낼 연체료가 없습니다.');
        if (reason.trim() === '') throw new Refusal('까닭을 적으세요.');
        this.store.write(
            by,
            `${member.name} 회원의 연체료 ${won(member.fee)}을 없앰: ${reason.trim()}`
        );
        member.fee = 0;
    }
    unblock(by, member) {
        if (member.blockedUntil < this.store.today) throw new Refusal('정지된 회원이 아닙니다.');
        member.blockedUntil = 0;
        this.store.write(by, `${member.name} 회원의 대출 정지를 풂`);
    }
}
