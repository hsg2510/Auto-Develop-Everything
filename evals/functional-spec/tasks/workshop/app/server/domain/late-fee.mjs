import { daysBetween } from './calendar.mjs';

const PER_DAY = 1000;
const MOST = 10_000;

/** 늦은 날마다 연체료를 매긴다. 보증금보다 많이 받지 않는다. */
export function lateFee({ due, returnedOn, deposit }) {
    const late = Math.max(0, daysBetween(due, returnedOn));
    return Math.min(late * PER_DAY, MOST, deposit);
}
export function lateFeeNotice(loan) {
    const fee = lateFee(loan);
    return fee > 0 ? `연체료 ${fee.toLocaleString('ko')}원을 카운터에서 내세요.` : '';
}
