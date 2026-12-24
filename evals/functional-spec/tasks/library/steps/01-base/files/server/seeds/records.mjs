/** 오늘을 기준으로 만든 처음 기록 */
export function records(today) {
    const loan = (id, book, member, from, due) => ({
        id,
        book,
        member,
        from: today + from,
        due: today + due,
        extended: 0,
        reminded: false,
    });
    const past = (id, book, member, from, back) => ({
        id,
        book,
        member,
        from: today + from,
        back: today + back,
    });
    return {
        loans: [
            loan(1, 1, 'gaon', -11, 3),
            loan(2, 2, 'gaon', -4, 10),
            loan(3, 4, 'haru', -20, -6),
            loan(4, 5, 'dodam', -7, 7),
            loan(5, 7, 'dodam', -7, 7),
            loan(6, 8, 'dodam', -6, 8),
            loan(7, 9, 'dodam', -10, 4),
            loan(8, 11, 'ian', -17, -3),
        ],
        past: [
            past(21, 3, 'gaon', -40, -28),
            past(22, 16, 'gaon', -4, -1),
            past(23, 5, 'narin', -35, -22),
            past(24, 12, 'byeol', -12, -3),
            past(25, 3, 'dodam', -60, -48),
        ],
        holds: [
            { id: 31, book: 2, member: 'narin', until: 0 },
            { id: 32, book: 10, member: 'narin', until: today + 1 },
            { id: 33, book: 10, member: 'byeol', until: 0 },
        ],
        reviews: [
            { id: 41, book: 3, member: 'dodam', text: '편지를 쓰고 싶어진다.', hidden: false },
            { id: 42, book: 5, member: 'narin', text: '구름 이름을 다 외웠다.', hidden: false },
        ],
        wishes: [
            {
                id: 51,
                member: 'narin',
                title: '느티나무 아래',
                author: '서가람',
                at: today - 3,
                state: 'open',
                reason: '',
            },
        ],
        bookings: [
            {
                id: 61,
                room: 'star',
                day: today,
                slot: 1,
                member: 'haru',
                people: 3,
                state: 'booked',
            },
            {
                id: 62,
                room: 'moon',
                day: today,
                slot: 2,
                member: 'dodam',
                people: 5,
                state: 'booked',
            },
            {
                id: 63,
                room: 'star',
                day: today + 1,
                slot: 0,
                member: 'gaon',
                people: 4,
                state: 'booked',
            },
        ],
        notices: [
            {
                id: 71,
                member: 'narin',
                at: today - 1,
                text: '‘바람의 지도’가 돌아왔습니다. 찾아가세요.',
                read: false,
            },
        ],
        log: [],
    };
}
