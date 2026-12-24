export const PARCEL = {
    offered: '선물 수락 대기',
    waiting: '출간 대기',
    ready: '배송 준비',
    shipping: '배송 중',
    arrived: '배송 완료',
};
export const DONE = {
    confirmed: '구매 확정',
    cancelled: '주문 취소',
    returned: '반품 완료',
};
const BEFORE_SENDING = new Set(['offered', 'waiting', 'ready']);

/** 나눠 보내면 바로 보낼 책을 한 꾸러미로, 예약 책을 출간일마다 한 꾸러미로 묶는다. */
export function groupParcels(lines, split) {
    if (!split) return [lines];
    const groups = Map.groupBy(lines, ({ preorder, published }) => (preorder ? published : ''));
    return [...groups].toSorted(([a], [b]) => a.localeCompare(b)).map(([, grouped]) => grouped);
}
export function createParcels(lines, { split, gift }) {
    return groupParcels(lines, split).map((grouped, at) => {
        const releases = grouped.filter(({ preorder }) => preorder).map((line) => line.published);
        const release = releases.toSorted().at(-1);
        const state = gift ? 'offered' : release ? 'waiting' : 'ready';
        return { no: at + 1, books: grouped.map(({ id }) => id), release, state };
    });
}
export function isBeforeSending({ state }) {
    return BEFORE_SENDING.has(state);
}
/** 남은 책이 하나도 없는 꾸러미는 뺀다. */
export function liveParcels(order, left) {
    return order.parcels.filter(({ books }) => left.some(({ id }) => books.includes(id)));
}
export function statusOf(order, left) {
    if (order.done) return DONE[order.done];
    if (order.request) return '반품 신청';
    const states = new Set(liveParcels(order, left).map(({ state }) => state));
    if (states.size === 1) return PARCEL[[...states][0]];
    return '꾸러미마다 다름';
}
