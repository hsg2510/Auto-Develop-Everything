import { monthOf } from '../clock.mjs';
import { Refusal } from '../web/refusal.mjs';
import { isClosed } from './closing.mjs';
import { parseAmount } from './form.mjs';
import { amountOf, dateOf } from './kinds.mjs';

const RESERVED = ['review', 'held', 'approved'];
const SPENT = ['paid', 'settled'];

function sum(requests, statuses) {
    return requests
        .filter(({ status }) => statuses.includes(status))
        .reduce((total, one) => total + amountOf(one), 0);
}
/** 팀의 한 달 예산과 쓴 정도. 예산을 정하지 않은 달은 undefined다. */
export function budgetOf(store, team, month, without) {
    const found = store.budgets.find((one) => one.team === team && one.month === month);
    if (!found) return;
    const requests = store.requests.filter(
        (one) =>
            one !== without && store.ownerOf(one).team === team && monthOf(dateOf(one)) === month
    );
    const reserved = sum(requests, RESERVED);
    const spent = sum(requests, SPENT);
    const used = reserved + spent;
    const percent = Math.floor((used / found.amount) * 100);
    return {
        team,
        month,
        amount: found.amount,
        reserved,
        spent,
        left: found.amount - used,
        percent,
    };
}
export function budgetSign({ percent }) {
    if (percent >= 100) return '초과';
    return percent >= 80 ? '주의' : '여유';
}
/** 이 신청까지 더하면 예산을 넘는지. */
export function goesOver(store, request) {
    const { team } = store.ownerOf(request);
    const budget = budgetOf(store, team, monthOf(dateOf(request)), request);
    return budget !== undefined && request.amount > budget.left;
}
export function changeBudget(store, user, { team, month, amount: written }) {
    if (user.role !== 'chief') throw new Refusal('재무 책임자만 바꿀 수 있습니다.', 403);
    const budget = budgetOf(store, team, month);
    if (!budget) throw new Refusal('없는 예산입니다.');
    if (isClosed(store, month)) throw new Refusal('마감한 달의 예산은 바꿀 수 없습니다.');
    const amount = parseAmount(written);
    if (!(amount > 0)) throw new Refusal('예산을 숫자로 적으세요.');
    if (amount < budget.reserved + budget.spent)
        throw new Refusal('이미 쓰거나 잡아 둔 금액보다 적게 줄일 수 없습니다.');
    store.budgets.find((one) => one.team === team && one.month === month).amount = amount;
    store.record(user, '예산 변경', { why: `${team} ${month} ${amount.toLocaleString('ko')}원` });
}
