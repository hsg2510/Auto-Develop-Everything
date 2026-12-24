export const ROLES = {
    staff: '직원',
    lead: '팀장',
    head: '본부장',
    finance: '재무',
    chief: '재무 책임자',
    auditor: '감사',
};
export function inFinance({ role }) {
    return role === 'finance' || role === 'chief';
}
export function isApprover({ role }) {
    return ['lead', 'head', 'finance', 'chief'].includes(role);
}
/** 자리를 비울 때 대리인을 세우는 역할. 재무는 여럿이라 따로 세우지 않는다. */
export function takesDeputy({ role }) {
    return role === 'lead' || role === 'head';
}
