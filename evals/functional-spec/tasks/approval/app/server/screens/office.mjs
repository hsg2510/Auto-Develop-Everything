import { currentAbsence } from '../domain/absence.mjs';
import {
    OPTIONAL,
    chooseNotices,
    noticesOf,
    readAll,
    readNotice,
    unreadOf,
} from '../domain/notices.mjs';
import { ROLES } from '../domain/people.mjs';
import { DEPUTY_LIMIT } from '../domain/policy.mjs';
import { action, esc, facts, hidden, table, won } from '../web/html.mjs';
import { Refusal } from '../web/refusal.mjs';

function loginPage(people, next) {
    const doors = people.map(({ id, name, team, role }) =>
        action('/login', `${name} (${team} ${ROLES[role]})`, {
            fields: hidden('id', id) + hidden('next', next),
        })
    );
    return `<h1>누구로 들어갈까요?</h1>${doors.join('')}`;
}
/** 다른 사이트로 나가는 주소는 받지 않는다. */
function inside(next) {
    return /^\/(?!\/)/u.test(next ?? '') ? next : '/';
}
function standInText(store, person) {
    const absence = currentAbsence(store, person);
    if (!absence) return ['자리에 있음', esc(person.name)];
    const until = `${absence.to}까지 부재`;
    const upper = person.role === 'lead' ? store.headOf(person.division) : store.chief();
    if (!absence.deputy) return [until, `${esc(upper.name)} (대신)`];
    const deputy = store.person(absence.deputy);
    return [
        until,
        `${esc(deputy.name)} (${won(DEPUTY_LIMIT)}까지 대신), 넘으면 ${esc(upper.name)}`,
    ];
}
function peoplePage(store) {
    const approvers = store.people.filter(({ role }) => role === 'lead' || role === 'head');
    const rows = approvers.map((one) => [
        one.role === 'lead' ? one.team : one.division,
        ROLES[one.role],
        esc(one.name),
        ...standInText(store, one),
    ]);
    const finance = store.people.filter(({ role }) => role === 'finance' || role === 'chief');
    return `<h1>오늘의 결재자</h1>
${table('팀장과 본부장', ['맡은 곳', '역할', '이름', '자리', '오늘 결재하는 사람'], rows)}
<h2>재무 검토</h2><ul>${finance.map((one) => `<li>${esc(one.name)} (${ROLES[one.role]})</li>`).join('')}</ul>`;
}

export function officeRoutes(store) {
    return [
        ['GET', '/login', ({ query }) => loginPage(store.people, inside(query.get('next')))],
        [
            'POST',
            '/login',
            ({ form, session, go }) => {
                if (!store.person(form.id)) throw new Refusal('모르는 사람입니다.');
                session.user = form.id;
                session.teamFilter = undefined;
                go(inside(form.next));
            },
        ],
        [
            'POST',
            '/logout',
            ({ session, go }) => {
                session.user = undefined;
                go('/login');
            },
        ],
        ['GET', '/people', () => peoplePage(store)],
    ];
}

function noticesPage(store, user) {
    const notices = noticesOf(store, user);
    const items = notices.map(({ id, on, text, read }) => {
        const mark = read ? '' : '<strong>새 알림</strong> ';
        return `<li>${mark}${on} · <a href="/notices/${id}">${esc(text)}</a></li>`;
    });
    const list = items.length > 0 ? `<ul>${items.join('')}</ul>` : '<p>알림이 없습니다.</p>';
    const all = unreadOf(store, user) > 0 ? action('/notices/read', '모두 읽음') : '';
    return `<h1>알림</h1>${all}${list}`;
}
function mePage(user) {
    const boxes = OPTIONAL.map(
        ({ name, text }) =>
            `<p><label><input type="checkbox" name="${name}"${user.muted.includes(name) ? '' : ' checked'}> ${text}</label></p>`
    );
    return `<h1>내 정보</h1>${facts([
        ['이름', esc(user.name)],
        ['팀', user.team],
        ['본부', user.division],
        ['역할', ROLES[user.role]],
    ])}<h2>받을 알림</h2><p>결재 요청과 반려, 보완 요청은 끌 수 없습니다.</p>
${action('/me', '저장', { fields: boxes.join('') })}`;
}

export function personalRoutes(store) {
    return [
        ['GET', '/notices', ({ user }) => noticesPage(store, user)],
        [
            'POST',
            '/notices/read',
            ({ user, go }) => {
                readAll(store, user);
                go('/notices');
            },
        ],
        [
            'GET',
            '/notices/:id',
            ({ user, params, go }) => {
                const notice = readNotice(store, user, params.id);
                go(notice?.request ? `/requests/${notice.request}` : '/notices');
            },
        ],
        ['GET', '/me', ({ user }) => mePage(user)],
        [
            'POST',
            '/me',
            ({ user, form, say, go }) => {
                chooseNotices(user, Object.keys(form));
                say('저장했습니다.');
                go('/me');
            },
        ],
    ];
}
