export const KINDS = ['소설', '에세이', '과학', '어린이', '참고 도서'];

export function books(today) {
    const book = (id, title, author, kind, more = {}) => ({
        id,
        title,
        author,
        kind,
        copies: 1,
        adult: false,
        added: today - 200 + id,
        ...more,
    });
    return [
        book(1, '느린 산책', '오지안', '에세이'),
        book(2, '밤의 도서관', '한세라', '소설'),
        book(3, '숲에서 온 편지', '오지안', '소설', { copies: 2 }),
        book(4, '작은 배의 항해', '류민', '소설'),
        book(5, '구름 관찰 일지', '송이든', '과학'),
        book(6, '검은 골목', '한세라', '소설', { adult: true }),
        book(7, '여름 수학', '류민', '과학'),
        book(8, '고래의 노래', '송이든', '과학', { copies: 2 }),
        book(9, '빵 굽는 새벽', '도윤슬', '에세이'),
        book(10, '바람의 지도', '도윤슬', '과학'),
        book(11, '달토끼의 이사', '마루한', '어린이'),
        book(12, '양말 도둑을 찾아라', '마루한', '어린이', { copies: 2 }),
        book(13, '마을 식물 도감', '편집부', '참고 도서'),
        book(14, '우리말 큰사전', '편집부', '참고 도서'),
        book(15, '안개 속의 증인', '한세라', '소설', { adult: true }),
        book(16, '겨울 부엌', '도윤슬', '에세이', { added: today - 5 }),
        book(17, '별을 세는 밤', '송이든', '어린이'),
        book(18, '종이 기차', '류민', '어린이', { added: today - 12 }),
    ];
}
