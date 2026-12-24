import { isOpen } from './open-days.mjs';
import { FEE_MOST, FEE_PER_DAY } from './policy.mjs';

/** 돌려줄 날 다음 날부터 오늘까지 도서관이 연 날만 센다. */
export function lateFee(due, today) {
    let days = 0;
    for (let day = due + 1; day <= today; day += 1) if (isOpen(day)) days += 1;
    return Math.min(days * FEE_PER_DAY, FEE_MOST);
}
