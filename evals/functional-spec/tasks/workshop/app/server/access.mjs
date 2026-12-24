export const ROLE = { member: '회원', staff: '운영진', owner: '창고지기' };

const team = ['staff', 'owner'];
const ALLOWED = {
    counter: team,
    checks: team,
    attendance: team,
    repairs: team,
    notices: team,
    stock: team,
    'stock:discard': ['owner'],
    days: ['owner'],
};
export function may(user, what) {
    return ALLOWED[what].includes(user.role);
}
