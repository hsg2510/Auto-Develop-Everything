/** 소액 지출은 팀장을 거치지 않고 넘긴다. */
export const AUTO_LIMIT = 30_000;

export function autoApproves({ kind, amount }) {
    return kind === 'expense' && amount <= AUTO_LIMIT;
}
