import { monthLabel, monthOf, moveMonth, today } from '../clock.mjs';
import { budgetOf, budgetSign, changeBudget } from '../domain/budget.mjs';
import { closeMonth, isClosed, reopenMonth, unpaidIn } from '../domain/closing.mjs';
import { ALLOWANCE, RECEIPT_OVER } from '../domain/kinds.mjs';
import { CHIEF_LIMIT, MERGE_DAYS, POLICY_LABELS, changePolicy } from '../domain/policy.mjs';
import { teamsFor } from '../domain/report.mjs';
import { action, facts, hidden, input, select, table, won } from '../web/html.mjs';
import { only } from './layout.mjs';

export function monthPicker(store, month) {
    const months = [...new Set(store.budgets.map((one) => one.month))].toSorted().toReversed();
    const entries = months.map((one) => [one, monthLabel(one)]);
    return `<form>${select('달', 'month', entries, month)}<button>보기</button></form>`;
}
export function chosenMonth(store, query) {
    const month = query.get('month');
    return store.budgets.some((one) => one.month === month) ? month : monthOf(today);
}
function budgetPage(store, user, month) {
    const chief = user.role === 'chief';
    const rows = teamsFor(store, user)
        .map((team) => budgetOf(store, team, month))
        .filter(Boolean)
        .map((one) => [
            one.team,
            won(one.amount),
            won(one.reserved),
            won(one.spent),
            won(one.left),
            `${one.percent}% ${budgetSign(one)}`,
            ...(chief ? [changeForm(one)] : []),
        ]);
    const heads = ['팀', '예산', '잡아 둔 금액', '쓴 금액', '남은 금액', '사용률'];
    return `<h1>예산</h1>${monthPicker(store, month)}
<p>제출한 신청은 지급하거나 정산할 때까지 예산을 잡아 둡니다. 보류와 보완 요청도 그대로 잡아 둡니다.</p>
${table(monthLabel(month), chief ? [...heads, '바꾸기'] : heads, rows, '예산이 없습니다.')}`;
}
function changeForm({ team, month, amount }) {
    const fields =
        hidden('team', team) +
        hidden('month', month) +
        input(`${team} 예산`, 'amount', amount, 'inputmode="numeric"');
    return action('/budgets', '바꾸기', { fields });
}
function policyPage(store, user) {
    const values = Object.entries(POLICY_LABELS);
    const change = values.map(
        ([name, label]) => `<p>${input(label, name, store.policy[name], 'inputmode="numeric"')}</p>`
    );
    const form = `<h2>기준 바꾸기</h2>${action('/policy', '저장', { fields: change.join('') })}`;
    return `<h1>결재 기준</h1>
${facts([
    ...values.map(([name, label]) => [label, won(store.policy[name])]),
    ['재무 책임자가 검토하는 금액', `${won(CHIEF_LIMIT)} 초과`],
    ['같은 거래처를 합쳐 보는 기간', `${MERGE_DAYS}일`],
    ['영수증 번호가 필요한 지출', `${won(RECEIPT_OVER)} 초과`],
    ['하루 일비', `국내 ${won(ALLOWANCE.domestic)}, 해외 ${won(ALLOWANCE.abroad)}`],
])}${user.role === 'chief' ? form : ''}`;
}

export function limitRoutes(store) {
    return [
        [
            'GET',
            '/budgets',
            ({ user, query }) => {
                only(user.role !== 'staff');
                return budgetPage(store, user, chosenMonth(store, query));
            },
        ],
        [
            'POST',
            '/budgets',
            ({ user, form, say, go }) => {
                changeBudget(store, user, form);
                say('예산을 바꿨습니다.');
                go(`/budgets?month=${form.month}`);
            },
        ],
        ['GET', '/policy', ({ user }) => policyPage(store, user)],
        [
            'POST',
            '/policy',
            ({ user, form, say, go }) => {
                changePolicy(store, user, form);
                say('결재 기준을 바꿨습니다.');
                go('/policy');
            },
        ],
    ];
}

const SHOWN_MONTHS = 6;

function closingPage(store) {
    const months = Array.from({ length: SHOWN_MONTHS }, (_none, at) =>
        moveMonth(monthOf(today), -at)
    );
    const rows = months.map((month) => {
        const closed = isClosed(store, month);
        const button = closed
            ? month === store.closedThrough &&
              action(`/closing/${month}/open`, '다시 열기', { fields: input('이유', 'reason') })
            : action(`/closing/${month}/close`, '마감', {
                  ask: `${monthLabel(month)}을 마감할까요?`,
              });
        return [
            monthLabel(month),
            closed ? '마감' : '열림',
            `${unpaidIn(store, month).length}건`,
            button || '',
        ];
    });
    return `<h1>월 마감</h1><p>마감한 달에 쓴 돈은 새로 제출할 수 없습니다.</p>
${table('최근 여섯 달', ['달', '상태', '지급 대기', ''], rows)}`;
}

export function closingRoutes(store) {
    const change = (name, message, work) => [
        'POST',
        `/closing/:month/${name}`,
        ({ user, params, form, say, go }) => {
            work(store, user, params.month, form.reason);
            say(`${monthLabel(params.month)}을 ${message}`);
            go('/closing');
        },
    ];
    return [
        [
            'GET',
            '/closing',
            ({ user }) => {
                only(user.role === 'chief');
                return closingPage(store);
            },
        ],
        change('close', '마감했습니다.', closeMonth),
        change('open', '다시 열었습니다.', reopenMonth),
    ];
}
