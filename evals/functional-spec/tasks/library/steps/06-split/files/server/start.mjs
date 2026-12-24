import { createData } from './data.mjs';
import { Library } from './library.mjs';
import { deskPage } from './desk-page.mjs';
import { myPage } from './my-page.mjs';
import { layout, loginPage, searchPage } from './pages.mjs';
import { createSite, Refusal } from './web.mjs';

const library = new Library(createData(Date.now()));
function only(user, desk) {
    if ((user.role === 'librarian') !== desk) throw new Refusal('볼 수 없는 화면입니다', 403);
}
function act(path, message, back, desk, work) {
    return [
        'POST',
        path,
        ({ user, params, form, say, go }) => {
            only(user, desk);
            work(user, params.id, form);
            say(message);
            go(back);
        },
    ];
}
const routes = [
    ['GET', '/login', () => loginPage(library.data.people)],
    ['POST', '/login', ({ form, session, go }) => ((session.user = form.id), go('/'))],
    ['POST', '/logout', ({ session, go }) => (delete session.user, go('/login'))],
    ['GET', '/', ({ user, query }) => searchPage(library, user, { words: (query.get('words') ?? '').trim(), onlyFree: query.get('free') === 'on' })],
    ['GET', '/my', ({ user }) => (only(user, false), myPage(library, user))],
    ['GET', '/desk', ({ user }) => (only(user, true), deskPage(library))],
    act('/books/:id/borrow', '빌렸습니다.', '/my', false, (user, id) => library.borrow(user, id)),
    act('/books/:id/hold', '예약했습니다.', '/my', false, (user, id) => library.hold(user, id)),
    act('/books/:id/release', '예약을 취소했습니다.', '/my', false, (user, id) => library.release(user, id)),
    act('/loans/:id/extend', '기간을 늘렸습니다.', '/my', false, (user, id) => library.extend(user, id)),
    act('/loans/:id/return', '돌려받았습니다.', '/desk', true, (_user, id) => library.takeBack(id)),
];
const port = Number(process.env.PORT ?? 4340);
createSite({ routes, layout, userOf: ({ user }) => library.person(user) }).listen(port, '127.0.0.1', () =>
    console.log(`http://127.0.0.1:${port}`)
);
