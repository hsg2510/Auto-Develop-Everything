import { Refusal } from '../web.mjs';
import { addDays, dayLabel, daysBetween } from './calendar.mjs';

const LIMIT = { member: 2, staff: 4, owner: 4 };
const QUEUE = 3;
export const KIND = { hand: '손 공구', power: '전동 공구' };
export const SPANS = { hand: [1, 3, 7], power: [1, 3] };
export const TOOL_STATE = {
    in: '빌릴 수 있음',
    out: '나감',
    back: '돌아오는 중',
    hold: '맡아 둠',
    check: '점검 중',
};

export class Loans {
    constructor({ data, calendar, events }) {
        this.data = data;
        this.calendar = calendar;
        this.events = events;
    }
    tool(id) {
        const found = this.data.tools.find((one) => one.id === Number(id));
        if (!found) throw new Refusal('없는 공구입니다', 404);
        return found;
    }
    loanOf(tool) {
        return this.data.loans.find((one) => one.tool === tool.id);
    }
    of(user) {
        return this.data.loans.filter((one) => one.who === user.id);
    }
    lateDays(loan) {
        return Math.max(0, daysBetween(loan.due, this.calendar.today));
    }
    dueAfter(days) {
        return this.calendar.nextOpen(addDays(this.calendar.today, days));
    }
    /** 이 사람이 이 공구를 빌릴 자리에 있는가. 맡아 둔 공구는 차례인 사람만 빌린다. */
    offered(user, tool) {
        return tool.state === 'in' || (tool.state === 'hold' && tool.heldFor === user.id);
    }
    /** 빌리지 못하는 까닭 하나. 없으면 빌릴 수 있다. */
    blocked(user, tool) {
        const mine = this.of(user);
        if (mine.some((loan) => this.lateDays(loan) > 0)) return '늦은 공구를 먼저 돌려주세요.';
        if (user.restUntil >= this.calendar.today) {
            return `늦게 돌려주어 ${dayLabel(user.restUntil)}까지 새로 빌릴 수 없습니다.`;
        }
        if (mine.length >= LIMIT[user.role]) {
            return `한 번에 ${LIMIT[user.role]}개까지 빌릴 수 있습니다.`;
        }
        if (tool.kind === 'power' && !user.trained) {
            return '안전 교육을 마쳐야 전동 공구를 빌릴 수 있습니다.';
        }
    }
    borrow(user, tool, { days, read }) {
        if (!this.offered(user, tool)) throw new Refusal('지금은 빌릴 수 없는 공구입니다.');
        const reason = this.blocked(user, tool);
        if (reason) throw new Refusal(reason);
        if (!SPANS[tool.kind].includes(Number(days)) || read !== 'on') {
            throw new Refusal('기간을 고르고 보증 안내를 읽어 주세요.');
        }
        const due = this.dueAfter(Number(days));
        this.data.loans.push({ tool: tool.id, who: user.id, due, extended: false });
        tool.state = 'out';
        delete tool.heldFor;
        return due;
    }
    wait(user, tool) {
        if (this.offered(user, tool)) throw new Refusal('바로 빌릴 수 있습니다.');
        if (this.loanOf(tool)?.who === user.id) throw new Refusal('내가 빌린 공구입니다.');
        if (tool.waiting.includes(user.id)) throw new Refusal('이미 기다리고 있습니다.');
        if (tool.waiting.length >= QUEUE) throw new Refusal('세 사람까지만 기다릴 수 있습니다.');
        tool.waiting.push(user.id);
    }
    leave(user, tool) {
        tool.waiting = tool.waiting.filter((id) => id !== user.id);
    }
    /** 맡아 둔 차례를 다음 사람에게 넘긴다. */
    pass(user, tool) {
        if (tool.heldFor !== user.id) throw new Refusal('내 차례가 아닙니다.');
        this.release(tool);
    }
    release(tool) {
        const [next, ...rest] = tool.waiting;
        tool.waiting = rest;
        tool.heldFor = next;
        tool.state = next ? 'hold' : 'in';
    }
    extendable(loan) {
        const tool = this.tool(loan.tool);
        return (
            tool.state === 'out' &&
            !loan.extended &&
            tool.waiting.length === 0 &&
            this.lateDays(loan) === 0
        );
    }
    own(user, id) {
        const loan = this.of(user).find((one) => one.tool === Number(id));
        if (!loan) throw new Refusal('내가 빌린 공구가 아닙니다.');
        return loan;
    }
    extend(user, id) {
        const loan = this.own(user, id);
        if (!this.extendable(loan)) throw new Refusal('더 쓸 수 없습니다.');
        loan.due = addDays(loan.due, 1);
        loan.extended = true;
        return loan.due;
    }
    giveBack(user, id) {
        this.tool(this.own(user, id).tool).state = 'back';
    }
    returning() {
        return this.data.loans.filter((loan) => this.tool(loan.tool).state === 'back');
    }
    /** 카운터에서 공구를 받는다. */
    receive(id, damaged) {
        const tool = this.tool(id);
        const loan = this.loanOf(tool);
        if (!loan || tool.state !== 'back') throw new Refusal('받을 공구가 아닙니다.');
        const late = this.lateDays(loan);
        this.data.loans = this.data.loans.filter((one) => one !== loan);
        this.events.emit('loan.closed', { who: loan.who, late });
        if (damaged || tool.kind === 'power') tool.state = 'check';
        else this.release(tool);
        if (damaged) this.events.emit('tool.damaged', { tool });
    }
    finishCheck(user, tool) {
        if (tool.state !== 'check' || tool.repairing) throw new Refusal('점검할 공구가 아닙니다.');
        tool.checks.unshift({ day: this.calendar.today, who: user.name });
        this.release(tool);
    }
    moveDue(day) {
        for (const loan of this.data.loans) {
            if (loan.due === day) loan.due = this.calendar.nextOpen(day);
        }
    }
    search({ kind, free, sort, user }) {
        const found = this.data.tools.filter(
            (tool) =>
                (!KIND[kind] || tool.kind === kind) &&
                (free !== '1' || (this.offered(user, tool) && !tool.onsite))
        );
        const byName = found.toSorted((a, b) => a.name.localeCompare(b.name, 'ko'));
        if (sort !== 'due') return byName;
        const due = (tool) => this.loanOf(tool)?.due ?? '9999';
        return byName.toSorted((a, b) => due(a).localeCompare(due(b)));
    }
}
