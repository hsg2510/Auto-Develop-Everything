import { monthOf } from '../clock.mjs';
import { budgetOf } from './budget.mjs';
import { amountOf, dateOf, KINDS, statusLabel } from './kinds.mjs';

export function teamsFor(store, user) {
    const teams = [...new Set(store.budgets.map(({ team }) => team))];
    if (user.role === 'lead') return [user.team];
    if (user.role !== 'head') return teams;
    return teams.filter((team) => store.leadOf(team)?.division === user.division);
}
/** 팀마다 한 달의 신청 수와 금액, 반려율. 작성 중인 신청은 세지 않는다. */
export function monthReport(store, user, month) {
    return teamsFor(store, user).map((team) => {
        const requests = store.requests.filter(
            (one) =>
                one.status !== 'draft' &&
                store.ownerOf(one).team === team &&
                monthOf(dateOf(one)) === month
        );
        const live = requests.filter(({ status }) => status !== 'rejected');
        const rejected = requests.length - live.length;
        return {
            team,
            count: requests.length,
            amount: live.reduce((sum, one) => sum + amountOf(one), 0),
            rejectedRate: requests.length > 0 ? Math.round((rejected / requests.length) * 100) : 0,
            budget: budgetOf(store, team, month),
        };
    });
}
export function exportRows(store, requests, month) {
    const rows = requests
        .filter((one) => one.status !== 'draft' && monthOf(dateOf(one)) === month)
        .toSorted((a, b) => a.id - b.id)
        .map((one) => [
            one.id,
            KINDS[one.kind].label,
            store.ownerOf(one).name,
            store.ownerOf(one).team,
            one.title,
            dateOf(one),
            one.amount,
            amountOf(one),
            statusLabel(one),
        ]);
    const head = ['번호', '종류', '신청한 사람', '팀', '제목', '쓴 날', '신청 금액', '인정 금액'];
    return [[...head, '상태'], ...rows];
}

/** 표 계산 프로그램이 수식으로 읽지 않게 앞에 작은따옴표를 붙인다. */
function cell(value) {
    const text = String(value);
    const safe = typeof value === 'string' && /^[=+\-@]/u.test(text) ? `'${text}` : text;
    return /[",\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
/** 한글이 깨지지 않게 BOM을 붙인다. */
export function toCsv(rows) {
    return (
        '\uFEFF' + rows.map((row) => row.map((one) => cell(one)).join(',')).join('\r\n') + '\r\n'
    );
}
