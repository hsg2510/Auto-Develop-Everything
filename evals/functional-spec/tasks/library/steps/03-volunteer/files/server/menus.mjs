/** 역할마다 메뉴에 나오는 화면 */
export const MENUS = {
    member: [
        ['/', '책 찾기'],
        ['/my', '내 서재'],
        ['/my/history', '지난 대출'],
        ['/rooms', '스터디룸'],
        ['/events', '행사'],
        ['/wishes', '희망 도서'],
        ['/my/notices', '알림'],
        ['/my/settings', '내 설정'],
    ],
    volunteer: [
        ['/', '책 찾기'],
        ['/desk', '반납 받기'],
    ],
    librarian: [
        ['/', '책 찾기'],
        ['/desk', '반납 받기'],
        ['/desk/pickup', '찾아갈 책'],
        ['/desk/members', '회원'],
        ['/desk/books', '책 관리'],
        ['/desk/rooms', '오늘의 스터디룸'],
        ['/wishes', '희망 도서'],
        ['/events', '행사'],
        ['/desk/report', '통계'],
        ['/desk/close', '하루 마감'],
    ],
};
