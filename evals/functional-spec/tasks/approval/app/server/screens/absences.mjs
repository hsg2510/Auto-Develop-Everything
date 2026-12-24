import { today } from '../clock.mjs';
import { absenceState, addAbsence, deputyChoices, endAbsence } from '../domain/absence.mjs';
import { DEPUTY_LIMIT } from '../domain/policy.mjs';
import { ROLES, takesDeputy } from '../domain/people.mjs';
import { action, esc, input, select, table, won } from '../web/html.mjs';
import { only } from './layout.mjs';

function absencePage(store, user) {
    const nameOf = (id) => (id ? esc(store.person(id).name) : '없음');
    const mine = store.absences.filter(({ who }) => who === user.id);
    const serving = store.absences.filter(({ deputy }) => deputy === user.id);
    const rows = mine.map((one) => {
        const state = absenceState(one);
        const label = state === '예정' ? '지우기' : '돌아왔습니다';
        const button = state === '지남' ? '' : action(`/absences/${one.id}/end`, label);
        return [`${one.from}부터 ${one.to}까지`, nameOf(one.deputy), state, button];
    });
    const servingRows = serving.map((one) => [
        nameOf(one.who),
        `${one.from}부터 ${one.to}까지`,
        absenceState(one),
    ]);
    const choices = deputyChoices(store, user).map(({ id, name, role }) => [
        id,
        `${name} (${ROLES[role]})`,
    ]);
    const upper = user.role === 'lead' ? '본부장' : '재무 책임자';
    const date = `type="date" required min="${today}"`;
    return `<h1>부재와 대리</h1>
<p>비우는 동안 대리인이 ${won(DEPUTY_LIMIT)}까지 대신 결재합니다. 그보다 크거나 대리인이 없으면 ${upper}에게 갑니다.</p>
${table('내 부재', ['기간', '대리인', '상태', ''], rows, '등록한 부재가 없습니다.')}
<h2>부재 등록</h2><form method="post" action="/absences">
${input('시작하는 날', 'from', '', date)} ${input('끝나는 날', 'to', '', date)}
${select('대리인', 'deputy', choices, '', '없음')}<button>등록</button></form>
${table('내가 대리인인 기간', ['맡긴 사람', '기간', '상태'], servingRows, '맡은 대리가 없습니다.')}`;
}

export function absenceRoutes(store) {
    return [
        [
            'GET',
            '/absences',
            ({ user }) => {
                only(takesDeputy(user));
                return absencePage(store, user);
            },
        ],
        [
            'POST',
            '/absences',
            ({ user, form, say, go }) => {
                addAbsence(store, user, form);
                say('부재를 등록했습니다.');
                go('/absences');
            },
        ],
        [
            'POST',
            '/absences/:id/end',
            ({ user, params, say, go }) => {
                endAbsence(store, user, params.id);
                say('부재를 끝냈습니다.');
                go('/absences');
            },
        ],
    ];
}
