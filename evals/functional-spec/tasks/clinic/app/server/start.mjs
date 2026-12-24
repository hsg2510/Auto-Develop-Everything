import { Clinic, DAYS, KINDS } from './clinic.mjs';
import { createData } from './data.mjs';
import { blockedPage, bookPage, deskPage, layout, loginPage, visitsPage } from './pages.mjs';
import { createSite, Refusal } from './web.mjs';

const clinic = new Clinic(createData());
function only(user, role) {
    if (user.role !== role) throw new Refusal('볼 수 없는 화면입니다', 403);
}
function choiceOf(read) {
    const offset = Number(read('offset') ?? 0);
    const kind = read('kind') ?? 'again';
    if (!Number.isInteger(offset) || offset < 0 || offset >= DAYS)
        throw new Refusal('오늘부터 이레 안에서 고르세요.');
    if (!(kind in KINDS)) throw new Refusal('진료 종류를 고르세요.');
    return { doctor: read('doctor') ?? 'lee', offset, kind };
}
const routes = [
    ['GET', '/login', () => loginPage(clinic.data.people)],
    ['POST', '/login', ({ form, session, go }) => ((session.user = form.id), go(form.id === 'desk' ? '/desk' : '/'))],
    ['POST', '/logout', ({ session, go }) => (delete session.user, go('/login'))],
    ['GET', '/', ({ user, query }) => (only(user, 'patient'), bookPage(clinic, choiceOf((name) => query.get(name))))],
    ['GET', '/visits', ({ user }) => (only(user, 'patient'), visitsPage(clinic, user))],
    [
        'POST',
        '/visits',
        ({ user, form, say, go }) => {
            only(user, 'patient');
            const choice = { ...choiceOf((name) => form[name]), start: Number(form.start) };
            say(clinic.book(user, choice, form) ? '예약했습니다.' : '자리가 나면 자동으로 예약됩니다.');
            go('/visits');
        },
    ],
    ['POST', '/visits/:id/cancel', ({ user, params, say, go }) => (clinic.cancel(user, params.id), say('취소했습니다.'), go('/visits'))],
    ['POST', '/waits/:at/leave', ({ user, params, say, go }) => (clinic.leave(user, Number(params.at)), say('그만 기다립니다.'), go('/visits'))],
    ['GET', '/desk', ({ user }) => (only(user, 'desk'), deskPage(clinic))],
    ['POST', '/desk/:id', ({ user, params, form, say, go }) => (clinic.mark(user, params.id, form.status), say('바꿨습니다.'), go('/desk'))],
    ['GET', '/blocked', ({ user }) => (only(user, 'desk'), blockedPage(clinic))],
    ['POST', '/blocked/:id', ({ user, params, say, go }) => (clinic.forgive(user, params.id), say('제한을 풀었습니다.'), go('/blocked'))],
];
const port = Number(process.env.PORT ?? 4330);
createSite({ routes, layout, userOf: ({ user }) => clinic.person(user) }).listen(port, '127.0.0.1', () =>
    console.log(`http://127.0.0.1:${port}`)
);
