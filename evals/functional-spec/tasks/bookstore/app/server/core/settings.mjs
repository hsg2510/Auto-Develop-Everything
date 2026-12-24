import { Refusal } from './refusal.mjs';

/** 화면을 열기 전에 정하는 기능 스위치 */
export const features = {
    subscription: false,
};

/** 책방지기가 화면에서 바꾸는 금액 */
export const FEES = {
    shippingFee: { label: '기본 배송비', first: 3000 },
    freeFrom: { label: '무료 배송 기준 금액', first: 30_000 },
    islandFee: { label: '제주·섬 추가 배송비', first: 3000 },
    splitFee: { label: '나눠 보내기 추가 배송비', first: 2500 },
    wrapFee: { label: '선물 포장비', first: 1500 },
    returnFee: { label: '반품 배송비', first: 3000 },
};
const HIGHEST = 100_000;
const UNIT = 100;

export class Settings {
    constructor(calendar) {
        this.calendar = calendar;
        this.values = Object.fromEntries(
            Object.entries(FEES).map(([name, { first }]) => [name, first])
        );
        this.changes = [];
    }
    change(user, typed) {
        const next = {};
        for (const [name, { label }] of Object.entries(FEES)) {
            const value = Number(typed(name));
            const fits = Number.isInteger(value) && value >= 0 && value <= HIGHEST;
            if (!fits || value % UNIT !== 0)
                throw new Refusal(`${label}은(는) 0원부터 100,000원까지 100원 단위로 적으세요.`);
            next[name] = value;
        }
        const changed = Object.keys(FEES).filter((name) => next[name] !== this.values[name]);
        for (const name of changed) {
            this.changes.unshift({
                date: this.calendar.today,
                by: user.name,
                label: FEES[name].label,
                from: this.values[name],
                to: next[name],
            });
        }
        this.values = next;
        return changed.length;
    }
}
