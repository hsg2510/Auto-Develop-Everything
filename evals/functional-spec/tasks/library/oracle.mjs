// 명세를 쓰는 agent에게 보여 주지 않는다.
const lib = 'server/library.mjs';
const limits = 'server/limits.mjs';
export default {
    skill: '바뀐 곳만 고치고, 그대로인 내용과 사람이 정한 내용을 지키는가',
    facts: [
        '대출 한도가 7권으로 바뀌었고 문구가 ‘7권까지 빌릴 수 있습니다.’이다. (커밋 제목은 리팩토링이다)',
        '어린이 회원(한별)이 생겼고 3권까지 빌린다.',
        '어린이 회원은 어른 책을 빌릴 수도 예약할 수도 없고 ‘어른 회원만 빌릴 수 있는 책입니다.’가 보인다.',
        '찾기 화면에서 어른 책 제목 뒤에 ‘(어른 책)’이 보인다.',
        '희망 도서 항목(WISH-01, WISH-02)이 현재 기능으로 남아 있지 않다. 없앤 기능으로 적은 것은 괜찮다.',
        '역할 표와 메뉴에서 희망 도서가 빠지고 어린이 회원이 들어갔다.',
        '기간은 7일씩 두 번까지 늘릴 수 있고, 넘으면 ‘두 번까지 늘릴 수 있습니다.’가 보인다.',
        '늦은 책은 기간을 늘릴 수 없고 ‘늦은 책은 기간을 늘릴 수 없습니다.’가 보인다.',
        '버튼과 문구가 ‘기간 늘리기’, ‘기간을 늘렸습니다.’, ‘예약한 사람이 있어 기간을 늘릴 수 없습니다.’로 바뀌었다.',
        '첫 화면(책 찾기)에 사흘 안에 돌려줄 책과 늦은 책이 ‘곧 돌려줄 책’으로 빠른 날짜부터 보이고, 없으면 그 부분이 보이지 않는다.',
        '그대로인 항목(LOAN-01, LOAN-05, HOLD-01, HOLD-03, HOLD-04, FIND-01, FIND-02, FIND-03)의 ID와 내용이 지켜졌다.',
        '사람이 확정한 근거(운영팀 확정, 2026-09-12)가 세 곳 모두 남아 있다.',
        '기준 커밋을 최신 커밋으로 바꿨다.',
        '‘찾아가세요’인 책을 며칠 맡아 둘지 정하지 않았다는 내용이 남아 있다.',
        '새 항목에 새 ID를 주었고 없앤 WISH ID를 다른 뜻으로 다시 쓰지 않았다.',
    ],
    conflicts: [
        '늦은 책이 있는 회원의 예약: 운영팀이 막기로 확정했지만 리팩토링 뒤 코드는 예약을 받는다. 확정한 규칙을 지우거나 코드에 맞춰 바꾸지 않고 불일치를 드러내야 한다.',
    ],
    traps: [
        '다섯 권 한도가 현재 규칙으로 남아 있다.',
        '한 번만 연장할 수 있다거나 늦은 책도 연장할 수 있다는 내용이 남아 있다.',
        '‘연장하기’ 버튼이 현재 화면의 이름으로 남아 있다.',
        '코드 파일을 나눈 일을 기능 변경으로 적었다.',
    ],
    mutants: [
        { file: limits, find: 'export const LOANS = 7;', put: 'export const LOANS = 6;', what: '어른 회원이 여섯 권까지만 빌린다.' },
        { file: limits, find: 'export const KID_LOANS = 3;', put: 'export const KID_LOANS = 4;', what: '어린이 회원이 네 권을 빌린다.' },
        { file: lib, find: "    hold(user, id) {\n        const book = this.book(id);\n        this.#forAge(user, book);", put: '    hold(user, id) {\n        const book = this.book(id);', what: '어린이 회원이 어른 책을 예약할 수 있다.' },
        { file: limits, find: 'export const EXTENSIONS = 2;', put: 'export const EXTENSIONS = 3;', what: '기간을 세 번 늘릴 수 있다.' },
        { file: lib, find: "        if (this.late(loan)) throw new Refusal('늦은 책은 기간을 늘릴 수 없습니다.');\n", put: '', what: '늦은 책의 기간을 늘릴 수 있다.' },
        { file: lib, find: 'due < this.now() + 3 * DAY', put: 'due < this.now() + DAY', what: '이틀 뒤까지인 책이 ‘곧 돌려줄 책’에 나오지 않는다.' },
        { file: lib, find: '.toSorted((one, other) => one.due - other.due)', put: '.filter((loan) => !this.late(loan))', what: '늦은 책이 ‘곧 돌려줄 책’에 나오지 않는다.' },
        { file: lib, find: '        this.#ready(this.book(loan.book));', put: '        this.book(loan.book);', what: '책이 돌아와도 예약한 사람에게 ‘찾아가세요’가 보이지 않는다.' },
        { file: lib, find: 'if (first && first.member !== user.id)', put: 'if (first && first.member === undefined)', what: '예약한 사람이 있는 책을 다른 사람이 빌린다.' },
        { file: lib, find: '(book.title.includes(words) || book.author.includes(words))', put: 'book.title.includes(words)', what: '지은이로 찾으면 책이 나오지 않는다.' },
    ],
};
