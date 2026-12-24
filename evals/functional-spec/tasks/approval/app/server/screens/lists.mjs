import { seesOffice, visibleTo } from '../domain/access.mjs';
import { dateOf, KINDS, STATUSES, statusLabel } from '../domain/kinds.mjs';
import { esc, input, select, table, won } from '../web/html.mjs';
import { only, teamTitle } from './layout.mjs';

const STATUS_OPTIONS = Object.entries(STATUSES);
const KIND_OPTIONS = Object.entries(KINDS).map(([key, { label }]) => [key, label]);

export function requestLink({ id, title, urgent }) {
    return `${urgent ? '[급함] ' : ''}<a href="/requests/${id}">${esc(title)}</a>`;
}
export function requestTable(store, caption, requests, empty = '신청이 없습니다.') {
    const rows = requests.map((one) => [
        requestLink(one),
        KINDS[one.kind].label,
        esc(store.ownerOf(one).name),
        dateOf(one),
        won(one.amount),
        statusLabel(one),
    ]);
    const heads = ['제목', '종류', '신청한 사람', '쓴 날', '금액', '상태'];
    return table(caption, heads, rows, empty);
}
function minePage(store, user, status) {
    const mine = store.requests.filter(({ owner }) => owner === user.id);
    const shown = status ? mine.filter((one) => one.status === status) : mine;
    return `<h1>내 신청</h1><p><a href="/new">새 신청 쓰기</a></p>
<form>${select('상태', 'status', STATUS_OPTIONS, status, '모든 상태')}<button>보기</button></form>
${requestTable(store, `신청 ${shown.length}건`, shown)}`;
}
function matches(store, request, { status, kind, q }) {
    if (status && request.status !== status) return false;
    if (kind && request.kind !== kind) return false;
    const words = [request.title, request.vendor ?? '', store.ownerOf(request).name];
    return words.some((one) => one.toLowerCase().includes(q.trim().toLowerCase()));
}
function teamPage(store, user, filter) {
    const all = visibleTo(store, user);
    const shown = all.filter((one) => matches(store, one, filter));
    return `<h1>${teamTitle(user)}</h1>
<form>${select('상태', 'status', STATUS_OPTIONS, filter.status, '모든 상태')}
${select('종류', 'kind', KIND_OPTIONS, filter.kind, '모든 종류')}
${input('제목, 거래처, 이름', 'q', filter.q)}<button>찾기</button> <a href="/team?reset=1">조건 지우기</a></form>
${seesOffice(user) ? '<p><a href="/export">내려받기</a></p>' : ''}
${requestTable(store, `${all.length}건 가운데 ${shown.length}건`, shown)}`;
}
/** 마지막에 찾은 조건을 다시 열 때도 쓴다. */
function rememberedFilter(session, query) {
    if (query.has('reset')) session.teamFilter = undefined;
    else if (query.size > 0)
        session.teamFilter = {
            status: query.get('status') ?? '',
            kind: query.get('kind') ?? '',
            q: query.get('q') ?? '',
        };
    return session.teamFilter ?? { status: '', kind: '', q: '' };
}

export function listRoutes(store) {
    return [
        [
            'GET',
            '/',
            ({ user, query, go }) => {
                if (user.role === 'auditor') return go('/team');
                return minePage(store, user, query.get('status'));
            },
        ],
        [
            'GET',
            '/team',
            ({ user, query, session }) => {
                only(user.role !== 'staff');
                return teamPage(store, user, rememberedFilter(session, query));
            },
        ],
    ];
}
