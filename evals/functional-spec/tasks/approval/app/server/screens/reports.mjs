import { monthLabel } from '../clock.mjs';
import { seesOffice, visibleTo } from '../domain/access.mjs';
import { budgetSign } from '../domain/budget.mjs';
import { amountOf, dateOf, statusLabel } from '../domain/kinds.mjs';
import { exportRows, monthReport, toCsv } from '../domain/report.mjs';
import { splitGroups } from '../domain/split.mjs';
import { esc, input, select, table, won } from '../web/html.mjs';
import { only } from './layout.mjs';
import { chosenMonth, monthPicker } from './money.mjs';
import { requestLink } from './lists.mjs';

const AUDIT_ROWS = 100;

function summaryPage(store, user, month) {
    const rows = monthReport(store, user, month).map((one) => [
        one.team,
        `${one.count}건`,
        won(one.amount),
        `${one.rejectedRate}%`,
        one.budget ? `${one.budget.percent}% ${budgetSign(one.budget)}` : '예산 없음',
    ]);
    const heads = ['팀', '신청', '금액 (반려 제외)', '반려율', '예산 사용률'];
    return `<h1>월별 현황</h1>${monthPicker(store, month)}${table(monthLabel(month), heads, rows)}`;
}
function splitsPage(store) {
    const groups = splitGroups(store).map(({ requests, total }) => {
        const [first] = requests;
        const rows = requests.map((one) => [
            requestLink(one),
            dateOf(one),
            won(amountOf(one)),
            statusLabel(one),
        ]);
        return `<h2>${esc(store.ownerOf(first).name)}, ${esc(first.vendor)}</h2>
${table(`합계 ${won(total)}`, ['제목', '쓴 날', '금액', '상태'], rows)}`;
    });
    return `<h1>나눠 낸 신청</h1><p>같은 사람이 같은 거래처에 7일 안에 쓴 돈을 합쳐서 팀장 전결 금액을 넘는 묶음입니다.</p>
${groups.join('') || '<p>묶음이 없습니다.</p>'}`;
}
function exportPage(store, month) {
    const months = [...new Set(store.budgets.map((one) => one.month))].toSorted().toReversed();
    const entries = months.map((one) => [one, monthLabel(one)]);
    return `<h1>내려받기</h1><p>볼 수 있는 신청을 쓴 날의 달로 골라 CSV로 내려받습니다.</p>
<form action="/export.csv">${select('달', 'month', entries, month)}<button>내려받기</button></form>`;
}
/** 누가 언제 무엇을 했는지. 감사가 무엇을 열어 봤는지는 재무 책임자만 본다. */
function auditPage(store, user, { who, q }) {
    const found = store.audit
        .filter((one) => user.role === 'chief' || one.what !== '열람')
        .filter((one) => !who || one.who === who)
        .filter((one) => `${one.what} ${one.title ?? ''} ${one.why}`.includes(q))
        .toReversed();
    const rows = found
        .slice(0, AUDIT_ROWS)
        .map((one) => [
            one.on,
            esc(store.person(one.who).name),
            esc(one.what),
            one.request ? requestLink({ id: one.request, title: one.title }) : '',
            esc(one.why),
        ]);
    const people = store.people.map(({ id, name }) => [id, name]);
    return `<h1>감사 이력</h1><form>${select('한 사람', 'who', people, who, '모두')}
${input('찾을 말', 'q', q)}<button>찾기</button></form>
${table(`${found.length}건`, ['날짜', '한 사람', '한 일', '신청', '이유와 내용'], rows, '기록이 없습니다.')}`;
}

export function reportRoutes(store) {
    return [
        [
            'GET',
            '/summary',
            ({ user, query }) => {
                only(user.role !== 'staff' && user.role !== 'lead');
                return summaryPage(store, user, chosenMonth(store, query));
            },
        ],
        [
            'GET',
            '/splits',
            ({ user }) => {
                only(seesOffice(user));
                return splitsPage(store);
            },
        ],
        [
            'GET',
            '/export',
            ({ user, query }) => {
                only(seesOffice(user));
                return exportPage(store, chosenMonth(store, query));
            },
        ],
        [
            'GET',
            '/export.csv',
            ({ user, query, file }) => {
                only(seesOffice(user));
                const month = chosenMonth(store, query);
                store.record(user, '내려받기', { why: monthLabel(month) });
                const rows = exportRows(store, visibleTo(store, user), month);
                file(`신청-${month}.csv`, 'text/csv', toCsv(rows));
            },
        ],
        [
            'GET',
            '/audit',
            ({ user, query }) => {
                only(user.role === 'chief' || user.role === 'auditor');
                return auditPage(store, user, {
                    who: query.get('who') ?? '',
                    q: (query.get('q') ?? '').trim(),
                });
            },
        ],
    ];
}
