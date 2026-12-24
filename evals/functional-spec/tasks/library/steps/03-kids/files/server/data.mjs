const DAY = 86_400_000;

/** 다시 띄우면 처음 자료로 돌아간다. */
export function createData(now) {
    return {
        people: [
            { id: 'gaon', name: '정가온', role: 'member' },
            { id: 'narin', name: '문나린', role: 'member' },
            { id: 'haru', name: '배하루', role: 'member' },
            { id: 'byeol', name: '한별', role: 'kid' },
            { id: 'desk', name: '사서', role: 'librarian' },
        ],
        books: [
            { id: 1, title: '느린 산책', author: '오지안' },
            { id: 2, title: '밤의 도서관', author: '한세라', adult: true },
            { id: 3, title: '숲에서 온 편지', author: '오지안' },
            { id: 4, title: '작은 배의 항해', author: '류민' },
            { id: 5, title: '구름 관찰 일지', author: '송이든' },
            { id: 6, title: '검은 골목', author: '한세라', adult: true },
            { id: 7, title: '여름 수학', author: '류민' },
            { id: 8, title: '고래의 노래', author: '송이든' },
            { id: 9, title: '빵 굽는 새벽', author: '도윤슬' },
            { id: 10, title: '바람의 지도', author: '도윤슬' },
        ],
        loans: [
            { id: 1, book: 1, member: 'gaon', due: now + 2 * DAY, extended: 0 },
            { id: 2, book: 2, member: 'gaon', due: now + 9 * DAY, extended: 0 },
            { id: 3, book: 4, member: 'haru', due: now - 3 * DAY, extended: 0 },
        ],
        holds: [{ book: 2, member: 'narin', ready: false }],
        wishes: [],
        next: 11,
    };
}
