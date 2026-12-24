import { monthOf } from '../core/calendar.mjs';
import { publishers } from '../data/books.mjs';
import { bundleOff } from '../pricing/bundle.mjs';

/** 받은 돈과 돌려준 돈, 출판사에 보낼 돈을 적는다. */
export class Ledger {
    constructor({ calendar }) {
        this.calendar = calendar;
        this.entries = [];
        this.settled = [];
    }
    receive(order) {
        this.entries.push({ kind: 'sale', order, cash: order.cash, date: order.date });
    }
    payBack(order, cash) {
        this.entries.push({ kind: 'refund', order, cash, date: this.calendar.today });
    }
    months() {
        const dates = [this.calendar.today, ...this.entries.map(({ date }) => date)];
        return [...new Set(dates.map((date) => monthOf(date)))].toSorted().toReversed();
    }
    /** 날마다 한 줄. 환불은 돌려준 날에 적는다. */
    days(month) {
        const chosen = this.entries.filter(({ date }) => monthOf(date) === month);
        return [...Map.groupBy(chosen, ({ date }) => date)]
            .toSorted(([a], [b]) => b.localeCompare(a))
            .map(([date, entries]) => {
                const sum = (kind) =>
                    entries
                        .filter((entry) => entry.kind === kind)
                        .reduce((total, { cash }) => total + cash, 0);
                const orders = entries.filter(({ kind }) => kind === 'sale').length;
                return { date, orders, received: sum('sale'), paidBack: sum('refund') };
            });
    }

    /** 쿠폰과 포인트는 책방이 부담하고 묶음 할인만 출판사와 나눈다. */
    settle(lines) {
        const bundled = bundleOff(lines);
        for (const { id, publisher, price, count } of lines) {
            const amount = (price - (bundled.get(id) ?? 0)) * count;
            this.settled.push({ month: monthOf(this.calendar.today), publisher, count, amount });
        }
    }
    settlement(month) {
        return Object.entries(publishers).map(([publisher, rate]) => {
            const rows = this.settled.filter(
                (one) => one.month === month && one.publisher === publisher
            );
            const count = rows.reduce((sum, row) => sum + row.count, 0);
            const amount = rows.reduce((sum, row) => sum + row.amount, 0);
            const fee = Math.floor((amount * rate) / 100);
            return { publisher, rate, count, amount, fee, pay: amount - fee };
        });
    }
}
