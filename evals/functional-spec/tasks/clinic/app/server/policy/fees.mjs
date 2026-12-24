import { EVENING, FEE, KINDS } from '../config/clinic.mjs';
import { ageOn, minutesOf, weekdayOf } from '../clock.mjs';

function isOffHours(start) {
    return weekdayOf(start) === 6 || minutesOf(start) >= EVENING;
}
function ageRate(age) {
    if (age < FEE.infant.under) return FEE.infant.percent;
    if (age > 65) return FEE.seniorPercent;
    return 100;
}
/** 진료비와 그렇게 된 까닭. 나이는 진료받는 날을 기준으로 센다. */
export function feeOf({ kind, start }, person) {
    const { fee, offHours, byAge, freeUnder = 0 } = KINDS[kind];
    const age = ageOn(person.birth, start);
    if (age < freeUnder) return { total: 0, reasons: [`만 ${freeUnder}세 미만 무료`] };
    const reasons = [];
    const added = offHours && isOffHours(start) ? FEE.offHoursPercent : 100;
    if (added > 100) reasons.push('저녁·토요일 30% 가산');
    const rate = byAge ? ageRate(age) : 100;
    if (rate < 100) reasons.push(`나이 ${100 - rate}% 할인`);
    return { total: Math.round((fee * added * rate) / 1_000_000) * 100, reasons };
}
