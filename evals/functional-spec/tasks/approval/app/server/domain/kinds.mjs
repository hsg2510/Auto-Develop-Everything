/**
 * 신청 종류마다 다른 것을 모은 표.
 * limits는 결재 기준(policy)의 이름이고, 그 금액을 넘으면 결재선에 단계가 더해진다.
 */
export const KINDS = {
    expense: {
        label: '지출',
        hint: '회사 일로 쓴 돈을 돌려받습니다.',
        limits: { head: 'headLimit', finance: 'leadLimit' },
        always: ['lead'],
        merges: true,
        pays: true,
    },
    trip: {
        label: '출장',
        hint: '다녀올 출장의 비용과 일비를 신청합니다.',
        limits: { head: 'tripLimit' },
        always: ['lead', 'finance'],
        merges: false,
        pays: true,
    },
    card: {
        label: '법인카드',
        hint: '법인카드로 쓴 돈을 정산합니다. 따로 지급하지 않습니다.',
        limits: { finance: 'cardLimit' },
        always: ['lead'],
        merges: true,
        pays: false,
    },
};
export const CATEGORIES = ['교통비', '식비', '비품', '접대비'];
export const PLACES = { domestic: '국내', abroad: '해외' };
/** 하루 일비. 떠나는 날과 돌아오는 날을 모두 센다. */
export const ALLOWANCE = { domestic: 30_000, abroad: 70_000 };
/** 이 금액을 넘는 지출은 영수증 번호가 있어야 한다. */
export const RECEIPT_OVER = 30_000;

export const STEPS = { lead: '팀장', head: '본부장', finance: '재무' };
export const STATUSES = {
    draft: '작성 중',
    review: '검토 중',
    held: '보류',
    supplement: '보완 요청',
    approved: '지급 대기',
    paid: '지급 완료',
    settled: '정산 완료',
    rejected: '반려됨',
};
export function stepOf(request) {
    return request.line[request.at];
}
export function statusLabel(request) {
    if (request.status !== 'review') return STATUSES[request.status];
    return `${STEPS[stepOf(request)]} 검토 중`;
}
/** 결재가 어느 단계에 머물러 있는지. 보류와 보완 요청도 그 단계에 머문다. */
export function isOpen({ status }) {
    return ['review', 'held', 'supplement'].includes(status);
}
/** 쓴 날. 출장은 떠나는 날로 본다. */
export function dateOf(request) {
    return request.kind === 'trip' ? request.startOn : request.usedOn;
}
/** 재무가 인정한 금액이 있으면 그 금액이다. */
export function amountOf(request) {
    return request.granted ?? request.amount;
}
