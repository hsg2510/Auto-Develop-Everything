import { createData } from './data.mjs';
import { createLayout, detailPage, formPage, inboxPage, listPage, loginPage, settingsPage } from './pages.mjs';
import { Desk } from './rules.mjs';
import { createSite, Refusal } from './web.mjs';

const desk = new Desk(createData());

function only(user, ...roles) {
    if (!roles.includes(user.role)) throw new Refusal('볼 수 없는 화면입니다', 403);
}
/** 신청 하나를 바꾸고 그 신청으로 돌아간다. */
function change(name, message, work) {
    return [
        'POST',
        `/requests/:id/${name}`,
        ({ params, user, form, say, go }) => {
            const request = desk.find(user, params.id);
            work(user, request, form);
            say(message);
            const visible = desk.data.requests.includes(request) && desk.sees(user, request);
            go(visible ? `/requests/${request.id}` : name === 'remove' ? '/' : '/inbox');
        },
    ];
}
const routes = [
    ['GET', '/login', () => loginPage(desk.data.people)],
    [
        'POST',
        '/login',
        ({ form, session, go }) => {
            if (!desk.person(form.id)) throw new Refusal('모르는 사람입니다.');
            session.user = form.id;
            go('/');
        },
    ],
    [
        'POST',
        '/logout',
        ({ session, go }) => {
            delete session.user;
            go('/login');
        },
    ],
    [
        'GET',
        '/',
        ({ user, query }) =>
            listPage(desk, '내 신청', desk.mine(user), {
                status: query.get('status'),
                action: '<p><a href="/new">새 신청 쓰기</a></p>',
            }),
    ],
    ['GET', '/new', () => formPage()],
    [
        'POST',
        '/requests',
        ({ user, form, say, go }) => {
            const { id } = desk.save(user, form);
            say('저장했습니다. 제출해야 결재가 시작됩니다.');
            go(`/requests/${id}`);
        },
    ],
    ['GET', '/requests/:id', ({ user, params }) => detailPage(desk, user, desk.find(user, params.id))],
    [
        'GET',
        '/requests/:id/edit',
        ({ user, params }) => {
            const request = desk.find(user, params.id);
            if (!desk.edits(user, request)) throw new Refusal('고칠 수 없는 신청입니다', 403);
            return formPage(request);
        },
    ],
    change('edit', '고쳤습니다.', (user, request, form) => desk.save(user, form, request)),
    change('submit', '제출했습니다.', (user, request) => desk.submit(user, request)),
    change('approve', '승인했습니다.', (user, request) => desk.approve(user, request)),
    change('reject', '반려했습니다.', (user, request, form) => desk.reject(user, request, form.reason)),
    change('withdraw', '거두었습니다.', (user, request) => desk.withdraw(user, request)),
    change('pay', '지급했습니다.', (user, request) => desk.pay(user, request)),
    change('remove', '삭제했습니다.', (user, request) => desk.remove(user, request)),
    [
        'POST',
        '/requests/:id/copy',
        ({ user, params, say, go }) => {
            const { id } = desk.copy(user, desk.find(user, params.id));
            say('복사했습니다.');
            go(`/requests/${id}`);
        },
    ],
    [
        'GET',
        '/inbox',
        ({ user }) => {
            only(user, 'lead', 'finance');
            return inboxPage(desk, desk.waiting(user));
        },
    ],
    [
        'GET',
        '/team',
        ({ user, query }) => {
            only(user, 'lead', 'finance');
            const title = user.role === 'lead' ? '팀 신청' : '전체 신청';
            return listPage(desk, title, desk.team(user), { status: query.get('status') });
        },
    ],
    [
        'GET',
        '/settings',
        ({ user }) => {
            only(user, 'lead');
            return settingsPage(user);
        },
    ],
    [
        'POST',
        '/settings',
        ({ user, form, say, go }) => {
            desk.away(user, form.away === 'on');
            say('바꿨습니다.');
            go('/settings');
        },
    ],
];
const port = Number(process.env.PORT ?? 4310);
createSite({
    routes,
    layout: createLayout(desk),
    userOf: ({ user }) => desk.person(user),
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
