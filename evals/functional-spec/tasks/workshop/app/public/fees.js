// 서버와 브라우저가 함께 쓰는 수리비 계산.
export const REPAIR_KINDS = {
    electric: { name: '전동 공구', fee: 8000 },
    hand: { name: '손 공구', fee: 4000 },
    furniture: { name: '가구', fee: 15_000 },
};
export const LARGE = 100;
export const URGENT_FEE = 5000;
export const PICKUP_FEE = 7000;
export const BLADE_FEE = 2000;

export function canBeUrgent({ kind }) {
    return kind === 'electric' || kind === 'hand';
}
export function canBePicked({ kind, size }) {
    return kind === 'furniture' && Number(size) > LARGE;
}
export function repairFee(form) {
    if (!REPAIR_KINDS[form.kind]) return 0;
    let fee = REPAIR_KINDS[form.kind].fee;
    if (form.urgent && canBeUrgent(form)) fee += URGENT_FEE;
    if (form.pickup && canBePicked(form)) fee += PICKUP_FEE;
    if (form.blade && form.kind === 'hand') fee += BLADE_FEE;
    return fee;
}
