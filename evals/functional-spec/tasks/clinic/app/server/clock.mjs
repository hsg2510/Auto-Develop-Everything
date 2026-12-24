export const MINUTE = 60_000;

const pad = (value) => String(value).padStart(2, '0');

/** `time`이 든 날부터 `offset`일 뒤의 자정. */
export function dayAt(time, offset = 0) {
    const day = new Date(time);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + offset);
    return day.getTime();
}
/** 2026-11-09 모양. */
export function dateKey(time) {
    const day = new Date(time);
    return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}
/** ‘2026-11-09’와 ‘10:30’을 시각으로 바꾼다. 없는 날짜면 undefined. */
export function timeAt(key, clock = '00:00') {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(key ?? '')) return;
    const time = new Date(`${key}T${clock}:00`).getTime();
    return Number.isNaN(time) || dateKey(time) !== key ? undefined : time;
}
export function minutesOf(time) {
    const at = new Date(time);
    return at.getHours() * 60 + at.getMinutes();
}
export function weekdayOf(time) {
    return new Date(time).getDay();
}
/** 두 시각 사이의 날짜 수. 하루 가운데 언제인지는 보지 않는다. */
export function daysBetween(from, to) {
    return Math.round((dayAt(to) - dayAt(from)) / (24 * 60 * MINUTE));
}
export function ageOn(birth, time) {
    const [year, month, date] = birth.split('-').map(Number);
    const day = new Date(time);
    const passed =
        day.getMonth() + 1 > month || (day.getMonth() + 1 === month && day.getDate() >= date);
    return day.getFullYear() - year - (passed ? 0 : 1);
}
export function dayLabel(time) {
    return new Date(time).toLocaleDateString('ko', {
        month: 'long',
        day: 'numeric',
        weekday: 'short',
    });
}
export function timeLabel(time) {
    return clockLabel(minutesOf(time));
}
export function clockLabel(minutes) {
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
