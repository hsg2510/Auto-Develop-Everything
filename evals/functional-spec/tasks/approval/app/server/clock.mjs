import { config } from './config.mjs';

const DAY = 86_400_000;
const text = (time) => new Date(time).toISOString().slice(0, 10);

/** 한국 날짜로 오늘. */
export const today = text(new Date(config.now).getTime() + 9 * 3_600_000);

export function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(value ?? '')) return false;
    const time = Date.parse(value);
    return !Number.isNaN(time) && text(time) === value;
}
export function addDays(date, days) {
    return text(Date.parse(date) + days * DAY);
}
/** 뒤 날짜에서 앞 날짜를 뺀 날수. */
export function daysBetween(from, to) {
    return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}
export function monthOf(date) {
    return date.slice(0, 7);
}
export function moveMonth(month, by) {
    const [year, number] = month.split('-').map(Number);
    return text(Date.UTC(year, number - 1 + by, 1)).slice(0, 7);
}
export function isMonth(value) {
    return isDate(`${value}-01`);
}
export function monthLabel(month) {
    const [year, number] = month.split('-').map(Number);
    return `${year}년 ${number}월`;
}
