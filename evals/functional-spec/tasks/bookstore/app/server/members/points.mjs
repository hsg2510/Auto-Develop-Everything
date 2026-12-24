import { addDays } from '../core/calendar.mjs';

const GRACE_DAYS = 7;

/** 포인트는 받은 묶음마다 마지막으로 쓸 수 있는 날이 있다. */
export class Points {
    constructor({ calendar }) {
        this.calendar = calendar;
        this.lots = [];
        this.history = [];
    }
    #open(user) {
        return this.lots
            .filter(({ owner, left }) => owner === user.id && left > 0)
            .toSorted((a, b) => a.until.localeCompare(b.until));
    }
    balance(user) {
        return this.#open(user).reduce((sum, { left }) => sum + left, 0);
    }
    lotsOf(user) {
        return this.#open(user);
    }
    historyOf(user) {
        return this.history.filter(({ owner }) => owner === user.id);
    }
    #record(user, change, why) {
        this.history.unshift({
            owner: user.id,
            date: this.calendar.today,
            why,
            change,
            balance: this.balance(user),
        });
    }
    #add(user, amount, until) {
        this.lots.push({ owner: user.id, left: amount, until });
    }
    give(user, amount, until, why) {
        if (amount <= 0) return;
        this.#add(user, amount, until);
        this.#record(user, amount, why);
    }
    /** 먼저 만료되는 묶음부터 뺀다. 가진 것보다 많으면 가진 만큼만 뺀다. */
    take(user, amount, why) {
        const slices = [];
        let rest = amount;
        for (const lot of this.#open(user)) {
            if (rest === 0) break;
            const part = Math.min(lot.left, rest);
            lot.left -= part;
            rest -= part;
            slices.push({ amount: part, until: lot.until });
        }
        if (rest < amount) this.#record(user, rest - amount, why);
        return slices;
    }
    /** 쓴 포인트를 돌려준다. 만료일은 그대로 두되 적어도 오늘부터 7일은 쓸 수 있게 한다. */
    giveBack(user, slices, amount, why) {
        const soonest = addDays(this.calendar.today, GRACE_DAYS);
        let rest = amount;
        while (rest > 0) {
            const slice = slices.at(-1);
            const part = Math.min(slice.amount, rest);
            this.#add(user, part, [slice.until, soonest].toSorted().at(-1));
            slice.amount -= part;
            rest -= part;
            if (slice.amount === 0) slices.pop();
        }
        if (amount > 0) this.#record(user, amount, why);
    }
    expire(user) {
        let gone = 0;
        for (const lot of this.#open(user)) {
            if (lot.until >= this.calendar.today) continue;
            gone += lot.left;
            lot.left = 0;
        }
        if (gone > 0) this.#record(user, -gone, '기간 만료');
        return gone;
    }
    expiringOn(user, date) {
        return this.#open(user)
            .filter(({ until }) => until === date)
            .reduce((sum, { left }) => sum + left, 0);
    }
}
