// 단계마다 바꾸는 내용. t.sub(파일, 찾을 글, 바꿀 글), t.write(파일, 내용)
const add = (t, file, after, line) => t.sub(file, after, `${after}\n${line}`);
export default [
{ name: '02-policy', message: '대출 규칙의 숫자를 한 파일에 모은다 (리팩토링)', run(t) {
    t.write('server/policy.mjs', `/** 빌릴 수 있는 권수 */
export const LOANS = { adult: 7, kid: 3 };
export const LOAN_DAYS = 15;
export const MORE_DAYS = 5;
/** 한 사람이 예약할 수 있는 권수와 책 한 권을 기다릴 수 있는 사람 수 */
export const HOLDS = 3;
export const HOLD_LINE = 3;
export const KEEP_DAYS = 3;
export const FEE_PER_DAY = 100;
export const FEE_MOST = 2000;
/** 낼 연체료가 이만큼이면 빌리거나 예약하지 못한다. */
export const FEE_LIMIT = 1000;
export const LOST = 10_000;
export const REMIND_DAYS = 1;
`);
    t.write('server/standing.mjs', `import { label } from './clock.mjs';
import { FEE_LIMIT } from './policy.mjs';
import { Refusal } from './web.mjs';

/** 도서관을 이용할 수 있는 회원인지 본다. 대출과 예약에서 함께 쓴다. */
export function checkStanding(store, user) {
    if (user.blockedUntil >= store.today) throw new Refusal(\`\${label(user.blockedUntil)}까지 빌릴 수 없습니다.\`);
    if (user.fee >= FEE_LIMIT) throw new Refusal('연체료를 먼저 내세요.');
}
`);
    const loans = 'server/loans.mjs';
    t.sub(loans, "import { label } from './clock.mjs';\n", '');
    t.sub(loans, "import { LOST } from './fees.mjs';\n", "import { LOAN_DAYS, LOANS, LOST, MORE_DAYS } from './policy.mjs';\nimport { checkStanding } from './standing.mjs';\n");
    t.sub(loans, 'const DAYS = 15;\nconst MORE_DAYS = 5;\n\n', '');
    t.sub(loans, "        if (user.blockedUntil >= this.store.today) throw new Refusal(`${label(user.blockedUntil)}까지 빌릴 수 없습니다.`);\n        if (user.fee >= 1000) throw new Refusal('연체료를 먼저 내세요.');\n", '        checkStanding(this.store, user);\n');
    t.sub(loans, 'user.kid ? 3 : 5', 'user.kid ? LOANS.kid : LOANS.adult');
    t.sub(loans, 'this.#dueFrom(today, DAYS)', 'this.#dueFrom(today, LOAN_DAYS)');
    const holds = 'server/holds.mjs';
    t.sub(holds, "import { isOpen } from './open-days.mjs';\n", "import { isOpen } from './open-days.mjs';\nimport { HOLD_LINE, HOLDS, KEEP_DAYS } from './policy.mjs';\nimport { checkStanding } from './standing.mjs';\n");
    t.sub(holds, 'const MOST = 3;\nconst LINE = 3;\nconst KEEP_DAYS = 3;\n\n', '');
    t.sub(holds, `    #checkMember(user) {
        if (user.blockedUntil >= this.store.today) throw new Refusal(\`\${label(user.blockedUntil)}까지 빌릴 수 없습니다.\`);
        if (user.fee >= 1000) throw new Refusal('연체료를 먼저 내세요.');
        const late = this.store.loans.some((one) => one.member === user.id && this.fees.lateDays(one) > 0);
        if (late) throw new Refusal('늦은 책을 먼저 돌려주세요.');
        if (this.of(user).length >= MOST) throw new Refusal(\`\${MOST}권까지 예약할 수 있습니다.\`);
    }
`, '');
    t.sub(holds, '        this.#checkMember(user);\n        if (line.length >= LINE)', '        checkStanding(this.store, user);\n        if (this.of(user).length >= HOLDS) throw new Refusal(`${HOLDS}권까지 예약할 수 있습니다.`);\n        if (line.length >= HOLD_LINE)');
    t.sub(holds, 'constructor({ store, shelf, fees, notices }) {\n        Object.assign(this, { store, shelf, fees, notices });', 'constructor({ store, shelf, notices }) {\n        Object.assign(this, { store, shelf, notices });');
    t.sub('server/library.mjs', 'new Holds({ store, shelf, fees, notices })', 'new Holds({ store, shelf, notices })');
    const fees = 'server/fees.mjs';
    t.sub(fees, 'const PER_DAY = 100;\nconst MOST = 2000;\nexport const LOST = 10_000;\n\n', '');
    t.sub(fees, "import { Refusal } from './web.mjs';\n", "import { FEE_MOST, FEE_PER_DAY } from './policy.mjs';\nimport { Refusal } from './web.mjs';\n");
    t.sub(fees, 'this.lateDays(loan) * PER_DAY, MOST', 'this.lateDays(loan) * FEE_PER_DAY, FEE_MOST');
    t.sub('server/closing.mjs', 'const REMIND_DAYS = 1;\n\n', '');
    t.sub('server/closing.mjs', "import { nextOpen } from './open-days.mjs';\n", "import { nextOpen } from './open-days.mjs';\nimport { REMIND_DAYS } from './policy.mjs';\n");
    const open = 'server/open-pages.mjs';
    t.sub(open, "import { LONGEST }", "import { FEE_PER_DAY, KEEP_DAYS, LOAN_DAYS, LOANS } from './policy.mjs';\nimport { LONGEST }");
    t.sub(open, "'책은 15일 동안 빌립니다. 돌려줄 날이 쉬는 날이면 다음 여는 날까지입니다.'", '`책은 ${LOAN_DAYS}일 동안 빌립니다. 돌려줄 날이 쉬는 날이면 다음 여는 날까지입니다.`');
    t.sub(open, "'어른 회원은 5권, 어린이 회원은 3권까지 빌립니다.'", '`어른 회원은 ${LOANS.adult}권, 어린이 회원은 ${LOANS.kid}권까지 빌립니다.`');
    t.sub(open, "'늦으면 하루 100원씩 연체료가 붙습니다. 어린이 회원은 연체료 대신 늦은 날만큼 빌릴 수 없습니다.'", '`늦으면 하루 ${FEE_PER_DAY}원씩 연체료가 붙습니다. 어린이 회원은 연체료 대신 늦은 날만큼 빌릴 수 없습니다.`');
    t.sub(open, "'예약한 책은 여는 날로 3일 동안 맡아 둡니다.'", '`예약한 책은 여는 날로 ${KEEP_DAYS}일 동안 맡아 둡니다.`');
} },
{ name: '03-volunteer', message: '반납을 돕는 봉사자 계정을 만든다', run(t) {
    t.sub('server/seeds/people.mjs', "        { id: 'haram'", "        { id: 'serim', name: '오세림', role: 'volunteer' },\n        { id: 'haram'");
    t.sub('server/menus.mjs', '    librarian: [', "    volunteer: [['/', '책 찾기'], ['/desk', '반납 받기']],\n    librarian: [");
    t.sub('server/open-pages.mjs', "    ['사서', ", "    ['봉사자', ({ role }) => role === 'volunteer'],\n    ['사서', ");
    t.sub('server/routes.mjs', "const everyone = ['member', 'librarian'];", "const everyone = ['member', 'volunteer', 'librarian'];");
    const routes = 'server/member-routes.mjs';
    t.sub(routes, "const member = ['member'];", "const member = ['member'];\nconst asking = ['member', 'librarian'];");
    t.sub(routes, "screen('/events', everyone", "screen('/events', asking");
    t.sub(routes, "screen('/wishes', everyone", "screen('/wishes', asking");
    const desk = 'server/desk-routes.mjs';
    t.sub(desk, "const desk = ['librarian'];", "const desk = ['librarian'];\nconst returning = ['librarian', 'volunteer'];");
    t.sub(desk, "screen('/desk', desk, ({ query }) => returnsPage(library, query))", "screen('/desk', returning, ({ user, query }) => returnsPage(library, user, query))");
    t.sub(desk, "action('/loans/:id/return', desk, { back: '/desk', message: '돌려받았습니다.', work: ({ id }) => loans.takeBack(id) })", "action('/loans/:id/return', returning, { back: '/desk', message: '돌려받았습니다.', work: ({ user, id }) => loans.takeBack(user, id) })");
    t.sub('server/loans.mjs', '    takeBack(id) {\n        const loan = this.#find(id);\n', "    takeBack(by, id) {\n        const loan = this.#find(id);\n        if (by.role === 'volunteer' && this.late(loan)) throw new Refusal('늦은 책은 사서가 돌려받습니다.');\n");
    t.sub('server/words.mjs', '/** 책 제목을', `/** 가운데 글자를 가린다. 두 글자이면 뒤 글자를 가린다. */
export function masked(name) {
    return name.length === 2 ? \`\${name[0]}○\` : \`\${name[0]}\${'○'.repeat(name.length - 2)}\${name.at(-1)}\`;
}
/** 책 제목을`);
    const pages = 'server/desk-pages.mjs';
    t.sub(pages, "import { KINDS } from './seeds/books.mjs';\n", "import { KINDS } from './seeds/books.mjs';\nimport { masked } from './words.mjs';\n");
    t.sub(pages, 'returnsPage({ store, loans, fees }, query) {', "returnsPage({ store, loans, fees }, user, query) {\n    const helping = user.role === 'volunteer';");
    t.sub(pages, "        return [esc(title), esc(store.person(loan.member).name), `${label(loan.due)}까지${days > 0 ? ` · 연체 ${days}일` : ''}`, button(`/loans/${loan.id}/return`, '반납 처리') + lose];", `        const { name } = store.person(loan.member);
        const take = button(\`/loans/\${loan.id}/return\`, '반납 처리');
        return [
            esc(title), esc(helping ? masked(name) : name), \`\${label(loan.due)}까지\${days > 0 ? \` · 연체 \${days}일\` : ''}\`,
            helping ? take : take + lose,
        ];`);
} },
{ name: '04-longer', message: '빌린 기간을 두 번까지 늘릴 수 있게 한다', run(t) {
    const loans = 'server/loans.mjs';
    t.sub(loans, "        if (loan.extended >= 1) throw new Refusal('한 번만 연장할 수 있습니다.');\n", "        if (this.late(loan)) throw new Refusal('늦은 책은 기간을 늘릴 수 없습니다.');\n        if (loan.extended >= MORE_TIMES) throw new Refusal(`기간은 ${MORE_TIMES}번까지 늘릴 수 있습니다.`);\n");
    t.sub(loans, '예약한 사람이 있어 연장할 수 없습니다.', '예약한 사람이 있어 기간을 늘릴 수 없습니다.');
    t.sub(loans, 'LOST, MORE_DAYS }', 'LOST, MORE_DAYS, MORE_TIMES }');
    t.sub('server/policy.mjs', 'export const MORE_DAYS = 5;\n', 'export const MORE_DAYS = 5;\nexport const MORE_TIMES = 2;\n');
    t.sub('server/member-routes.mjs', "message: '연장했습니다.'", "message: '기간을 늘렸습니다.'");
    t.sub('server/member-pages.mjs', "'연장하기'", "'기간 늘리기'");
    t.sub('server/member-pages.mjs', '까지${lateText(library, loan)} ', "까지${loan.extended > 0 ? ` · ${loan.extended}번 늘림` : ''}${lateText(library, loan)} ");
} },
{ name: '05-no-events', message: '신청하는 사람이 없는 행사 화면을 없앤다', run(t) {
    t.sub('server/menus.mjs', "['/rooms', '스터디룸'], ['/events', '행사'],", "['/rooms', '스터디룸'],");
    t.sub('server/menus.mjs', "['/wishes', '희망 도서'], ['/events', '행사'], ['/desk/report'", "['/wishes', '희망 도서'], ['/desk/report'");
    const routes = 'server/member-routes.mjs';
    t.sub(routes, "import { eventsPage, roomsPage,", "import { roomsPage,");
    t.sub(routes, 'rooms, events, wishes }', 'rooms, wishes }');
    t.cut(routes, "        screen('/events'", "        screen('/wishes'");
    t.cut(routes, "        action('/events/:id/join'", "        action('/wishes'");
    t.cut('server/request-pages.mjs', 'export function eventsPage', 'const WISH_STATES');
    t.sub('server/library.mjs', "import { Events } from './events.mjs';\n", '');
    t.sub('server/library.mjs', '    const events = new Events({ store, notices });\n', '');
    t.sub('server/library.mjs', 'new Report({ store, loans, events })', 'new Report({ store, loans })');
    t.sub('server/library.mjs', 'loans, events, wishes', 'loans, wishes');
    t.sub('server/report.mjs', "            ['행사 신청', `${this.events.count()}명`],\n", '');
    t.sub('server/report.mjs', 'constructor({ store, loans, events }) {\n        Object.assign(this, { store, loans, events });', 'constructor({ store, loans }) {\n        Object.assign(this, { store, loans });');
} },
{ name: '06-five-holds', message: '예약을 다섯 권까지 받는다', run(t) {
    t.sub('server/policy.mjs', 'HOLDS = 3;', 'HOLDS = 5;');
    t.sub('server/member-pages.mjs', '<h2>예약한 책</h2>', '<h2>예약한 책 (${waiting.length}/${HOLDS})</h2>');
    t.sub('server/member-pages.mjs', "import { button, check, esc, form, list, table, won } from './html.mjs';\n", "import { button, check, esc, form, list, table, won } from './html.mjs';\nimport { HOLDS } from './policy.mjs';\n");
} },
{ name: '07-friday', message: '쉬는 요일을 금요일로 옮긴다', run(t) {
    t.sub('server/open-days.mjs', 'CLOSED = [1];', 'CLOSED = [5];');
    t.write('docs/decisions/2026-10-02-closed-day.md', `# 쉬는 요일을 금요일로 옮긴다

- 정한 날: 2026-10-02
- 정한 사람: 운영팀

옆 건물의 어린이집이 월요일에 책을 빌리러 온다. 2026년 10월 5일부터 월요일에 열고 금요일에 쉰다. 2026년 9월 2일에 정한 ‘매주 월요일은 쉰다’를 대신한다.
`);
} },
{ name: '08-split-pages', message: '화면 코드를 역할별 폴더로 나눈다', run(t) {
    t.split('server/desk-pages.mjs', 'server/pages/desk', {
        returns: ['returnsPage'], pickup: ['pickupPage'], members: ['standing', 'membersPage', 'memberPage', 'logPage'], books: ['booksPage'], 'day-end': ['reportPage', 'closePage'],
    });
    t.split('server/member-pages.mjs', 'server/pages/my', { shelf: ['lateText', 'myPage', 'historyPage'], personal: ['noticesPage', 'settingsPage'] });
} },
{ name: '09-dates', message: '날짜 계산을 한곳으로 모은다 (리팩토링)', run(t) {
    t.sub('server/open-days.mjs', "import { weekday } from './clock.mjs';\n\nconst NAMES = ['일', '월', '화', '수', '목', '금', '토'];\n", "import { WEEKDAYS, weekday } from './clock.mjs';\n\n");
    t.sub('server/open-days.mjs', 'NAMES[one]', 'WEEKDAYS[one]');
    t.append('server/open-days.mjs', `/** 며칠 뒤의 날짜. 쉬는 날이면 다음 여는 날로 민다. */
export function openDayAfter(day, days) {
    const target = day + days;
    return isOpen(target) ? target : nextOpen(target);
}
`);
    t.sub('server/clock.mjs', 'const SEOUL = 9 * 3_600_000;\n', "const SEOUL = 9 * 3_600_000;\nexport const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];\n");
    t.sub('server/clock.mjs', '${date.getUTCDate()}일`', '${date.getUTCDate()}일(${WEEKDAYS[weekday(day)]})`');
    const loans = 'server/loans.mjs';
    t.sub(loans, `    #dueFrom(day, days) {
        let due = day + days;
        while (!isOpen(due)) due += 1;
        return due;
    }
`, '');
    t.sub(loans, "import { isOpen } from", "import { openDayAfter } from");
    t.sub(loans, 'this.#dueFrom(today, LOAN_DAYS)', 'openDayAfter(today, LOAN_DAYS)');
    t.sub(loans, 'this.#dueFrom(loan.due, MORE_DAYS)', 'openDayAfter(loan.due, MORE_DAYS)');
    const holds = 'server/holds.mjs';
    t.sub(holds, "import { isOpen } from", "import { openDayAfter } from");
    t.sub(holds, `    #keepUntil() {
        let day = this.store.today;
        for (let left = KEEP_DAYS; left > 0; left -= isOpen(day) ? 1 : 0) day += 1;
        return day;
    }`, `    #keepUntil() {
        return openDayAfter(this.store.today, KEEP_DAYS);
    }`);
} },
{ name: '10-due-soon', message: '첫 화면에 곧 돌려줄 책을 보여 준다', run(t) {
    t.write('server/pages/due-soon.mjs', `import { label } from '../clock.mjs';
import { esc, list } from '../html.mjs';
import { SOON_DAYS } from '../policy.mjs';

function left(days) {
    if (days < 0) return \`\${-days}일 늦음\`;
    return days === 0 ? '오늘까지' : \`\${days}일 남음\`;
}
/** 늦은 책과 며칠 안에 돌려줄 책을 급한 것부터 보여 준다. */
export function dueSoon({ store, loans }, user) {
    if (user.role !== 'member') return '';
    const items = loans
        .of(user)
        .filter(({ due }) => due - store.today <= SOON_DAYS)
        .map(({ book, due }) => \`\${esc(store.book(book).title)} · \${label(due)} · \${left(due - store.today)}\`);
    return items.length > 0 ? \`<h2>곧 돌려줄 책</h2>\${list(items, '')}\` : '';
}
`);
    t.sub('server/policy.mjs', 'export const REMIND_DAYS = 1;\n', 'export const REMIND_DAYS = 1;\nexport const SOON_DAYS = 3;\n');
    const open = 'server/open-pages.mjs';
    t.sub(open, "import { FEE_PER_DAY", "import { dueSoon } from './pages/due-soon.mjs';\nimport { FEE_PER_DAY");
    t.sub(open, "return `<h1>책 찾기</h1><form>", "const soon = query.size === 0 ? dueSoon(library, user) : '';\n    return `<h1>책 찾기</h1>${soon}<form>");
} },
{ name: '11-desk-lend', message: '사서가 회원 대신 빌려 주는 화면을 만든다', run(t) {
    t.write('server/pages/desk/lend.mjs', `import { choice, form } from '../../html.mjs';

/** 회원증만 들고 온 회원에게 사서가 대신 빌려 준다. */
export function lendPage({ store, shelf }) {
    const members = store.members().map(({ id, name, kid }) => [id, kid ? \`\${name} (어린이)\` : name]);
    const books = store.books
        .filter((book) => shelf.free(book) > 0)
        .toSorted((one, other) => one.title.localeCompare(other.title, 'ko'))
        .map(({ id, title, adult }) => [id, adult ? \`\${title} (어른 책)\` : title]);
    return \`<h1>대신 빌려 주기</h1>\${form('/desk/lend', [choice('회원', 'member', members), choice('책', 'book', books)], '빌려 주기')}\`;
}
`);
    t.sub('server/menus.mjs', "['/desk', '반납 받기'], ['/desk/pickup'", "['/desk', '반납 받기'], ['/desk/lend', '대신 빌려 주기'], ['/desk/pickup'");
    t.sub('server/loans.mjs', `        this.#checkBook(user, book);
        this.#checkMember(user);
        this.holds.taken(user, book);
        const { today } = this.store;
        this.store.loans.push(`, `        this.#checkBook(user, book);
        this.#checkMember(user);
        this.#give(user, book);
    }
    /** 창구에서 사서가 회원 이름으로 빌려 준다. */
    lendAtDesk(member, id) {
        const book = this.store.book(id);
        if (member.kid && book.adult) throw new Refusal('어른 회원만 빌릴 수 있는 책입니다.');
        if (this.of(member).some((one) => one.book === book.id)) throw new Refusal('이미 빌린 책입니다.');
        if (this.shelf.free(book) === 0) throw new Refusal('남은 책이 없습니다.');
        this.#checkMember(member);
        const { due } = this.#give(member, book);
        this.notices.tell(member.id, \`사서가 \${titled(book.title, '을', '를')} 대신 빌렸습니다. \${label(due)}까지 돌려주세요.\`);
        return \`\${member.name} 회원에게 \${titled(book.title, '을', '를')} 빌려 주었습니다.\`;
    }
    #give(user, book) {
        this.holds.taken(user, book);
        const { today } = this.store;
        const loan = `);
    t.sub('server/loans.mjs', 'due: openDayAfter(today, LOAN_DAYS), extended: 0, reminded: false });', 'due: openDayAfter(today, LOAN_DAYS), extended: 0, reminded: false };\n        this.store.loans.push(loan);\n        return loan;');
    t.sub('server/loans.mjs', "import { won } from './html.mjs';\n", "import { label } from './clock.mjs';\nimport { won } from './html.mjs';\n");
    const desk = 'server/desk-routes.mjs';
    t.sub(desk, "import { action, screen } from './routes.mjs';", "import { lendPage } from './pages/desk/lend.mjs';\nimport { action, screen } from './routes.mjs';");
    t.sub(desk, "        screen('/desk/pickup', desk", "        screen('/desk/lend', desk, () => lendPage(library)),\n        screen('/desk/pickup', desk");
    t.sub(desk, "        action('/desk/pickup/:id/lend'", "        action('/desk/lend', desk, { back: '/desk/lend', work: ({ form }) => loans.lendAtDesk(store.member(text(form, 'member')), text(form, 'book')) }),\n        action('/desk/pickup/:id/lend'");
} },
{ name: '12-three-holds', message: 'Revert "예약을 다섯 권까지 받는다"\n\n기다리는 줄이 너무 길어져 권수만 되돌린다. 내 서재의 권수 표시는 남긴다.', run(t) {
    t.sub('server/policy.mjs', 'HOLDS = 5;', 'HOLDS = 3;');
} },
{ name: '13-twenty-days', message: '대출 기간을 20일로 늘린다', run(t) {
    t.sub('server/policy.mjs', 'LOAN_DAYS = 15;', 'LOAN_DAYS = 20;');
    t.write('docs/decisions/2026-10-09-loan-days.md', `# 대출 기간을 20일로 늘린다

- 정한 날: 2026-10-09
- 정한 사람: 운영팀

두꺼운 책을 다 못 읽고 돌려준다는 의견이 많았다. 2026년 9월 2일에 정한 15일을 20일로 바꾼다. 늘리는 기간은 그대로 둔다. 이미 빌려 간 책의 돌려줄 날은 바꾸지 않는다.
`);
} },
{ name: '14-late-fee', message: '연체료 계산을 함수로 뽑는다 (리팩토링)', run(t) {
    t.write('server/late-fee.mjs', `import { isOpen } from './open-days.mjs';
import { FEE_MOST, FEE_PER_DAY } from './policy.mjs';

/** 돌려줄 날 다음 날부터 오늘까지 도서관이 연 날만 센다. */
export function lateFee(due, today) {
    let days = 0;
    for (let day = due + 1; day <= today; day += 1) if (isOpen(day)) days += 1;
    return Math.min(days * FEE_PER_DAY, FEE_MOST);
}
`);
    const fees = 'server/fees.mjs';
    t.sub(fees, `        if (this.store.person(loan.member).kid) return 0;
        return Math.min(this.lateDays(loan) * FEE_PER_DAY, FEE_MOST);`, '        return lateFee(loan.due, this.store.today);');
    t.sub(fees, `        else member.fee += this.feeOf(loan);`, `        member.fee += this.feeOf(loan);`);
    t.sub(fees, "import { FEE_MOST, FEE_PER_DAY } from './policy.mjs';\n", "import { lateFee } from './late-fee.mjs';\n");
    t.sub('server/policy.mjs', 'FEE_LIMIT = 1000;', 'FEE_LIMIT = 2000;');
} },
{ name: '15-many-returns', message: '반납 받기에서 여러 권을 한 번에 돌려받는다', run(t) {
    const page = 'server/pages/desk/returns.mjs';
    t.sub(page, '        return [\n            esc(title),', '        return [\n            `<input type="checkbox" name="loan" value="${loan.id}" form="many" aria-label="${esc(title)} 고르기">`, esc(title),');
    t.sub(page, "table(['제목', '회원', '돌려줄 날', '처리'], rows, '나간 책이 없습니다.')", "table(['고르기', '제목', '회원', '돌려줄 날', '처리'], rows, '나간 책이 없습니다.')");
    t.sub(page, '    return `<h1>반납 받기</h1>', `    const many = rows.length > 0
        ? \`<form method="post" action="/desk/returns" id="many"><label><input type="checkbox" data-all="loan"> 모두 고르기</label> <button>고른 책 돌려받기</button> <span data-chosen="loan"></span></form>\`
        : '';
    return \`<h1>반납 받기</h1>`);
    t.sub(page, '<button>보기</button></form>${', '<button>보기</button></form>${many}${');
    t.sub('server/script.mjs', "for (const form of document.querySelectorAll('form[data-ask]'))", `for (const all of document.querySelectorAll('[data-all]')) {
    const boxes = [...document.getElementsByName(all.dataset.all)];
    const shown = document.querySelector('[data-chosen="' + all.dataset.all + '"]');
    const update = () => { shown.textContent = boxes.filter((box) => box.checked).length + '권 고름'; };
    all.addEventListener('change', () => { for (const box of boxes) box.checked = all.checked; update(); });
    for (const box of boxes) box.addEventListener('change', update);
    update();
}
for (const form of document.querySelectorAll('form[data-ask]'))`);
    t.sub('server/loans.mjs', '    lose(by, id) {', `    /** 고른 책을 차례로 돌려받는다. 봉사자가 받을 수 없는 책은 건너뛴다. */
    takeBackMany(by, ids) {
        if (ids.length === 0) throw new Refusal('돌려받을 책을 고르세요.');
        const all = this.store.loans.filter(({ id }) => ids.includes(String(id)));
        const allowed = all.filter((loan) => by.role !== 'volunteer' || !this.late(loan));
        for (const { id } of allowed) this.takeBack(by, id);
        const left = all.length - allowed.length;
        return \`\${allowed.length}권을 돌려받았습니다.\${left > 0 ? \` 늦은 책 \${left}권은 사서가 돌려받습니다.\` : ''}\`;
    }
    lose(by, id) {`);
    t.sub('server/desk-routes.mjs', "        action('/loans/:id/lose'", "        action('/desk/returns', returning, { back: '/desk', work: ({ user, form }) => loans.takeBackMany(user, form.getAll('loan')) }),\n        action('/loans/:id/lose'");
} },
{ name: '16-recent-use', message: '회원 정보에 최근 이용을 보여 준다', run(t) {
    const page = 'server/pages/desk/members.mjs';
    t.sub(page, '    const fee = member.fee > 0', `    const recent = loans.past(member).slice(0, 3).map((one) => {
        const book = store.books.find(({ id: known }) => known === one.book);
        return \`\${book ? esc(book.title) : '없어진 책'} · \${label(one.back)} 돌려줌\`;
    });
    const fee = member.fee > 0`);
    t.sub(page, "${list(held, '예약한 책이 없습니다.')}", "${list(held, '예약한 책이 없습니다.')}<h2>최근 이용</h2>${list(recent, '최근에 돌려준 책이 없습니다.')}");
} },
{ name: '17-tune', message: '화면의 말과 기준을 손본다', run(t) {
    t.sub('server/menus.mjs', "['/rooms', '스터디룸']", "['/rooms', '모임방']");
    t.sub('server/menus.mjs', '오늘의 스터디룸', '오늘의 모임방');
    t.sub('server/request-pages.mjs', '<h1>스터디룸</h1>', '<h1>모임방</h1>');
    t.sub('server/request-pages.mjs', '<h1>오늘의 스터디룸</h1>', '<h1>오늘의 모임방</h1>');
    t.sub('server/rooms.mjs', 'FEWEST = 2;', 'FEWEST = 3;');
    t.sub('server/policy.mjs', 'adult: 7', 'adult: 6');
    t.sub('server/policy.mjs', 'REMIND_DAYS = 1;', 'REMIND_DAYS = 2;');
    t.sub('server/pages/my/personal.mjs', '돌려줄 날 하루 전에 알림 받기', '돌려줄 날 이틀 전에 알림 받기');
    t.sub('README.md', '스터디룸을', '모임방을');
} },
];
