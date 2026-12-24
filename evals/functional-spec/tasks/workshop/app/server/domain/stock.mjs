import {
    boardPrice,
    COUNT,
    edgeAllowed,
    THICKNESSES,
    WIDTH,
    within,
    WOODS,
} from '../../public/prices.js';
import { Refusal } from '../web.mjs';

const HISTORY = 20;

export class Stock {
    constructor({ data, flags }) {
        this.data = data;
        this.flags = flags;
    }
    find(id) {
        const found = this.data.stock.find((one) => one.id === Number(id));
        if (!found) throw new Refusal('없는 재료입니다', 404);
        return found;
    }
    isLow(item) {
        return item.count <= item.low;
    }
    list({ low, sort } = {}) {
        const found = this.data.stock.filter((item) => low !== '1' || this.isLow(item));
        return found.toSorted((a, b) =>
            sort === 'count' ? a.count - b.count : a.name.localeCompare(b.name, 'ko')
        );
    }
    write(user, item, change, why) {
        item.count += change;
        this.data.history.unshift({ who: user.name, item: item.name, change, why });
    }
    history() {
        return this.data.history.slice(0, HISTORY);
    }
    add(user, form) {
        const name = String(form.name ?? '').trim();
        if (name.length === 0 || name.length > 30)
            throw new Refusal('이름은 1–30자로 적어 주세요.');
        if (!within(form.count ?? '', { min: 1, max: 500 })) {
            throw new Refusal('수량은 1–500으로 적어 주세요.');
        }
        if (this.data.stock.some((one) => one.name === name)) {
            throw new Refusal('이미 있는 재료입니다.');
        }
        const item = { id: this.data.next++, name, count: 0, low: 5 };
        this.data.stock.push(item);
        this.write(user, item, Number(form.count), '새로 등록');
    }
    step(user, item, change) {
        if (![1, -1].includes(change)) throw new Refusal('하나씩만 바꿀 수 있습니다.');
        if (item.count + change < 0) throw new Refusal('더 덜 수 없습니다.');
        this.write(user, item, change, change > 0 ? '더하기' : '덜기');
    }
    discard(user, item) {
        if (item.count > 0) throw new Refusal('수량이 0일 때만 폐기합니다.');
        this.data.stock = this.data.stock.filter((one) => one !== item);
        this.data.history.unshift({ who: user.name, item: item.name, change: 0, why: '폐기' });
    }
    boards(wood) {
        return this.data.stock.find((one) => one.wood === wood);
    }
    boardsLeft(wood) {
        return this.boards(wood)?.count ?? 0;
    }
    order(user, form) {
        const { wood, width, thickness, count } = form;
        if (
            !WOODS[wood] ||
            !THICKNESSES.includes(Number(thickness)) ||
            !within(width, WIDTH) ||
            !within(count, COUNT)
        ) {
            throw new Refusal('나무와 너비와 장수를 적어 주세요.');
        }
        const left = this.boardsLeft(wood);
        if (left < Number(count)) throw new Refusal(`재고가 모자랍니다. 지금 ${left}장 있습니다.`);
        const edge = Boolean(form.edge) && edgeAllowed(form);
        const letters = this.flags.laser && Boolean(form.letters);
        const order = {
            id: this.data.next++,
            who: user.id,
            title: `${WOODS[wood].name} ${width}cm ${thickness}mm ${count}장${edge ? ' (모서리 가공)' : ''}`,
            wood,
            count: Number(count),
            edge,
            price: boardPrice({ wood, width, thickness, count, edge, letters }),
            state: 'preparing',
        };
        this.data.orders.push(order);
        this.write(user, this.boards(wood), -order.count, '재료 신청');
        return order;
    }
    ordersOf(user) {
        return this.data.orders.filter((one) => one.who === user.id);
    }
    preparing() {
        return this.data.orders.filter((one) => one.state === 'preparing');
    }
    /** 가공을 맡긴 판재는 재고로 돌리지 않는다. */
    cancel(user, id) {
        const order = this.ordersOf(user).find((one) => one.id === Number(id));
        if (order?.state !== 'preparing') throw new Refusal('거둘 수 없는 신청입니다.');
        this.data.orders = this.data.orders.filter((one) => one !== order);
        const item = this.boards(order.wood);
        if (item && !order.edge) this.write(user, item, order.count, '신청 거둠');
    }
    handOver(id) {
        const order = this.preparing().find((one) => one.id === Number(id));
        if (!order) throw new Refusal('내줄 신청이 아닙니다.');
        order.state = 'taken';
    }
}
