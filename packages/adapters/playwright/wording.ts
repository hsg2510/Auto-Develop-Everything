import type { Area } from '@ade/contracts';

const hues: readonly (readonly [number, string])[] = [
    [15, '빨간'],
    [45, '주황'],
    [70, '노란'],
    [165, '초록'],
    [200, '청록'],
    [255, '파란'],
    [290, '보라'],
    [345, '분홍'],
    [361, '빨간'],
];
/** Rough name of a colour given as #rrggbb. */
export function colorName(tone: string): string {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map(
        (at) => Number.parseInt(tone.slice(at, at + 2), 16) / 255
    );
    const high = Math.max(r, g, b);
    const spread = high - Math.min(r, g, b);
    if (spread < 0.09) return high > 0.92 ? '흰' : high < 0.22 ? '검은' : '회색';
    const sector =
        high === r
            ? ((g - b) / spread) % 6
            : high === g
              ? (b - r) / spread + 2
              : (r - g) / spread + 4;
    const hue = (sector * 60 + 360) % 360;
    return hues.find(([limit]) => hue < limit)?.[1] ?? '빨간';
}
function percent(value: number): string {
    return String(Math.round(value * 100)) + '%';
}
/** Middle of an area, in percent from the left and from the top. */
export function placeName({ x, y, width, height }: Area): string {
    return percent(x + width / 2) + ', ' + percent(y + height / 2);
}
