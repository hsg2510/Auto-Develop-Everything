import { Refusal } from '../web/refusal.mjs';
import { parseAmount } from './form.mjs';

export const POLICY_LABELS = {
    leadLimit: '팀장 전결 금액 (지출)',
    headLimit: '본부장 결재 기준 (지출)',
    tripLimit: '본부장 결재 기준 (국내 출장)',
    cardLimit: '팀장 전결 금액 (법인카드)',
};
/** 대리인이 결재할 수 있는 가장 큰 금액. */
export const DEPUTY_LIMIT = 1_000_000;
/** 이 금액을 넘으면 재무 검토를 재무 책임자가 맡는다. */
export const CHIEF_LIMIT = 3_000_000;
/** 같은 거래처의 신청을 모아서 보는 날수. */
export const MERGE_DAYS = 7;
export const MAX_REJECTIONS = 3;

/** 새 기준은 다음에 제출하는 신청부터 쓴다. 이미 정해진 결재선은 그대로 둔다. */
export function changePolicy(store, user, form) {
    if (user.role !== 'chief') throw new Refusal('재무 책임자만 바꿀 수 있습니다.', 403);
    const next = {};
    for (const [name, label] of Object.entries(POLICY_LABELS)) {
        const amount = parseAmount(form[name]);
        if (!(amount >= 10_000)) throw new Refusal(`${label}: 10,000원 이상으로 적으세요.`);
        next[name] = amount;
    }
    if (next.leadLimit >= next.headLimit)
        throw new Refusal('본부장 결재 기준은 팀장 전결 금액보다 커야 합니다.');
    Object.assign(store.policy, next);
    store.record(user, '결재 기준 변경');
}
