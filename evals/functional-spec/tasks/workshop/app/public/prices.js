// 서버와 브라우저가 함께 쓰는 재료 값 계산.
export const WOODS = {
    pine: { name: '소나무', rate: 60 },
    oak: { name: '참나무', rate: 140 },
    birch: { name: '자작나무', rate: 110 },
    walnut: { name: '호두나무', rate: 220 },
};
export const THICKNESSES = [12, 18, 30];
export const WIDTH = { min: 10, max: 120 };
export const COUNT = { min: 1, max: 50 };
export const LENGTH = { min: 30, max: 400 };
const EDGE_FEE = 3000;
const LETTER_FEE = 5000;
const MANY = 10;

function floorTo100(value) {
    return Math.floor(value / 100) * 100;
}
export function within(value, { min, max }) {
    const number = Number(value);
    return value !== '' && Number.isInteger(number) && number >= min && number <= max;
}
export function edgeAllowed({ wood, thickness }) {
    return wood === 'oak' && Number(thickness) === 30;
}
export function boardPrice({ wood, width, thickness, count, edge, letters }) {
    const thick = Number(thickness) === 30 ? 1.5 : 1;
    const discount = Number(count) > MANY ? 0.9 : 1;
    const boards = floorTo100(WOODS[wood].rate * width * thick * count * discount);
    return boards + (edge ? EDGE_FEE * count : 0) + (letters ? LETTER_FEE : 0);
}
export function beamPrice({ length, dried }) {
    return floorTo100(length * 45 * (dried ? 1.2 : 1));
}
