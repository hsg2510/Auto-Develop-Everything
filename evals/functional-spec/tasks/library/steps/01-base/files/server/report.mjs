import { isoDay, monthOf } from './clock.mjs';

const TOP = 3;

export class Report {
    constructor({ store, loans, events }) {
        Object.assign(this, { store, loans, events });
    }
    /** 이달에 빌려 간 기록. 돌려받은 것도 센다. */
    #thisMonth() {
        const month = monthOf(this.store.today);
        return [...this.store.loans, ...this.store.past].filter(
            ({ from }) => monthOf(from) === month
        );
    }
    numbers() {
        const month = monthOf(this.store.today);
        return [
            ['이달에 빌려 간 책', `${this.#thisMonth().length}권`],
            [
                '이달에 돌려받은 책',
                `${this.store.past.filter(({ back }) => monthOf(back) === month).length}권`,
            ],
            [
                '지금 늦은 책',
                `${this.store.loans.filter((loan) => this.loans.late(loan)).length}권`,
            ],
            ['행사 신청', `${this.events.count()}명`],
        ];
    }
    popular() {
        const counts = new Map();
        for (const { book } of this.#thisMonth()) counts.set(book, (counts.get(book) ?? 0) + 1);
        return this.store.books
            .filter(({ id }) => counts.has(id))
            .map((book) => ({ title: book.title, count: counts.get(book.id) }))
            .toSorted(
                (one, other) =>
                    other.count - one.count || one.title.localeCompare(other.title, 'ko')
            )
            .slice(0, TOP);
    }
    /** 엑셀에서 한글이 깨지지 않게 BOM을 붙인다. */
    csv() {
        const lines = this.store.loans
            .toSorted((one, other) => one.due - other.due)
            .map((loan) => [
                this.store.book(loan.book).title,
                this.store.person(loan.member).name,
                isoDay(loan.from),
                isoDay(loan.due),
                this.loans.late(loan) ? '연체' : '대출 중',
            ]);
        return (
            '\uFEFF' +
            [['제목', '회원', '빌린 날', '돌려줄 날', '상태'], ...lines]
                .map((line) => line.join(','))
                .join('\r\n')
        );
    }
}
