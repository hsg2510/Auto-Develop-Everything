import { label } from './clock.mjs';
import { FEE_LIMIT } from './policy.mjs';
import { Refusal } from './web.mjs';

/** 도서관을 이용할 수 있는 회원인지 본다. 대출과 예약에서 함께 쓴다. */
export function checkStanding(store, user) {
    if (user.blockedUntil >= store.today)
        throw new Refusal(`${label(user.blockedUntil)}까지 빌릴 수 없습니다.`);
    if (user.fee >= FEE_LIMIT) throw new Refusal('연체료를 먼저 내세요.');
}
