/** 첫 영업일 전에 있었던 일을 실제 기능으로 다시 밟아 채운다. */
export function seed(shop) {
    const { calendar, points, box, orders, delivery, cart, reviews, alerts } = shop;
    const opening = calendar.today;
    const [narae, eunbyeol, hajun] = shop.people;
    const buy = (user, ids) => {
        for (const id of ids) cart.add(user, id);
        return orders.place(user, { points: 0, island: false });
    };
    const deliver = (order, sent, arrived) => {
        calendar.today = sent;
        delivery.send(order, order.parcels[0]);
        calendar.today = arrived;
        delivery.arrive(order, order.parcels[0]);
    };

    calendar.today = '2026-05-01';
    points.give(narae, 1200, '2026-05-31', '책의 날 행사');
    points.give(narae, 3000, '2027-01-15', '지난 구매 적립');
    points.give(eunbyeol, 500, '2026-08-31', '가입 축하');
    points.give(hajun, 1000, '2026-06-06', '책의 날 행사');
    points.give(hajun, 8000, '2027-03-01', '지난 구매 적립');
    box.issue(narae, 'BOOK3000');
    box.issue(eunbyeol, 'WELCOME10');
    box.issue(hajun, 'KIDS15');
    box.issue(hajun, 'SHIPFREE');

    calendar.today = '2026-05-06';
    const first = buy(narae, [2, 14]);
    deliver(first, '2026-05-07', '2026-05-09');
    calendar.today = '2026-05-10';
    delivery.confirm(first);

    calendar.today = '2026-05-22';
    deliver(buy(hajun, [12, 13]), '2026-05-23', '2026-05-25');

    reviews.import({ book: 1, by: 'hajun', stars: 5, text: '아이와 매일 밤 함께 읽습니다.' });
    reviews.import({ book: 1, by: 'narae', stars: 4, text: '그림이 따뜻하고 글이 짧아 좋아요.' });
    reviews.import({ book: 14, by: 'hajun', stars: 3, text: '지도가 조금 더 컸으면 합니다.' });
    alerts.clear();
    calendar.today = opening;
}
