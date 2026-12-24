const TITLES = 3;
const PERCENT = 10;

/**
 * 같은 시리즈의 서로 다른 책이 세 종류 이상이면 그 시리즈의 모든 권을 깎는다.
 * 책 번호마다 한 권에서 깎을 금액을 돌려준다.
 */
export function bundleOff(lines) {
    const bySeries = Map.groupBy(
        lines.filter(({ series, preorder, fixed }) => series && !preorder && !fixed),
        ({ series }) => series
    );
    const off = new Map();
    for (const group of bySeries.values()) {
        if (group.length < TITLES) continue;
        for (const { id, price } of group) off.set(id, Math.floor((price * PERCENT) / 1000) * 10);
    }
    return off;
}
