const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const HALF_HOUR = 30 * MINUTE;
/** 오늘부터 `offset`일 뒤의 자정. */
export function dayAt(now, offset) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + offset);
    return day.getTime();
}
export function dayLabel(time) {
    return new Date(time).toLocaleDateString('ko', { month: 'long', day: 'numeric', weekday: 'short' });
}
export function timeLabel(time) {
    const at = new Date(time);
    return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}
export { DAY, MINUTE };
