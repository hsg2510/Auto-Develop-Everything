// Drawings of the studio as data. The browser script draws them and asks what a click hit.
export interface Point {
    readonly x: number;
    readonly y: number;
}
export type Form =
    | { readonly form: 'rect'; readonly at: Point; readonly width: number; readonly height: number }
    | { readonly form: 'circle'; readonly at: Point; readonly radius: number }
    | {
          readonly form: 'ring';
          readonly at: Point;
          readonly radius: number;
          readonly inner: number;
      }
    | { readonly form: 'polygon'; readonly points: readonly Point[] };
export interface Item {
    readonly id: string;
    readonly shape: Form;
    readonly color: string;
}
/** The part of a 2D context that the drawings need. */
export type Pen = Pick<
    CanvasRenderingContext2D,
    | 'arc'
    | 'beginPath'
    | 'closePath'
    | 'fill'
    | 'fillRect'
    | 'fillStyle'
    | 'fillText'
    | 'font'
    | 'lineTo'
    | 'lineWidth'
    | 'moveTo'
    | 'rect'
    | 'stroke'
    | 'strokeStyle'
    | 'textAlign'
    | 'textBaseline'
>;

function rect(x: number, y: number, width: number, height: number): Form {
    return { form: 'rect', at: { x, y }, width, height };
}
function distance(from: Point, to: Point): number {
    return Math.hypot(from.x - to.x, from.y - to.y);
}
/** Even-odd rule, the same one for every outline without crossings. */
function inside(points: readonly Point[], { x, y }: Point): boolean {
    let within = false;
    let before = points.at(-1);
    for (const point of points) {
        if (
            before !== undefined &&
            point.y > y !== before.y > y &&
            x < ((before.x - point.x) * (y - point.y)) / (before.y - point.y) + point.x
        )
            within = !within;
        before = point;
    }
    return within;
}
export function covers(shape: Form, point: Point): boolean {
    switch (shape.form) {
        case 'rect': {
            const { at, width, height } = shape;
            const dx = point.x - at.x;
            const dy = point.y - at.y;
            return dx >= 0 && dy >= 0 && dx < width && dy < height;
        }
        case 'circle': {
            return distance(shape.at, point) <= shape.radius;
        }
        case 'ring': {
            const away = distance(shape.at, point);
            return away <= shape.radius && away >= shape.inner;
        }
        case 'polygon': {
            return inside(shape.points, point);
        }
    }
}
/** The item on top, which is the one drawn last. */
export function itemAt<T extends Item>(items: readonly T[], point: Point): T | undefined {
    return items.findLast((item) => covers(item.shape, point));
}
function trace(pen: Pen, shape: Form): void {
    pen.beginPath();
    switch (shape.form) {
        case 'rect': {
            pen.rect(shape.at.x, shape.at.y, shape.width, shape.height);
            break;
        }
        case 'circle': {
            pen.arc(shape.at.x, shape.at.y, shape.radius, 0, Math.PI * 2);
            break;
        }
        case 'ring': {
            const { at, radius, inner } = shape;
            pen.arc(at.x, at.y, radius, 0, Math.PI * 2);
            pen.moveTo(at.x + inner, at.y);
            pen.arc(at.x, at.y, inner, 0, Math.PI * 2, true);
            break;
        }
        case 'polygon': {
            for (const [index, { x, y }] of shape.points.entries())
                if (index === 0) pen.moveTo(x, y);
                else pen.lineTo(x, y);
            break;
        }
    }
    pen.closePath();
}
function paint(pen: Pen, { shape, color }: Item, outline?: string): void {
    trace(pen, shape);
    pen.fillStyle = color;
    pen.fill();
    if (outline === undefined) return;
    pen.strokeStyle = outline;
    pen.lineWidth = 4;
    pen.stroke();
}

/** A place that the side panel can describe. */
export interface Place extends Item {
    readonly name: string;
    readonly fact: string;
    /** Each button shows its answer below. A link leaves the page. */
    readonly offers: readonly Offer[];
}
export type Offer =
    | { readonly label: string; readonly answer: string }
    | { readonly label: string; readonly href: string };
export const planSize = { width: 640, height: 400 } as const;
export const places: readonly Place[] = [
    {
        id: 'hall-1',
        name: '제1전시실',
        fact: '바닥 넓이 120㎡',
        shape: rect(32, 64, 180, 120),
        color: '#2f7f79',
        offers: [
            { label: '작품 배치 보기', answer: '회화 12점을 네 벽에 나누어 겁니다.' },
            { label: '벽면 길이 보기', answer: '네 벽을 합쳐 46m입니다.' },
        ],
    },
    {
        id: 'round-hall',
        name: '원형 홀',
        fact: '바닥 넓이 64㎡',
        shape: { form: 'circle', at: { x: 320, y: 130 }, radius: 52 },
        color: '#d98e32',
        offers: [{ label: '울림 시험 결과 보기', answer: '울림이 1.4초 동안 이어집니다.' }],
    },
    {
        id: 'corner-hall',
        name: 'ㄱ자 전시실',
        fact: '바닥 넓이 150㎡',
        shape: {
            form: 'polygon',
            points: [
                { x: 420, y: 72 },
                { x: 600, y: 72 },
                { x: 600, y: 212 },
                { x: 530, y: 212 },
                { x: 530, y: 132 },
                { x: 420, y: 132 },
            ],
        },
        color: '#5b6fb5',
        offers: [
            { label: '가벽 위치 보기', answer: '꺾이는 곳에 가벽 두 개를 세웁니다.' },
            { label: '관람 동선 보기', answer: '왼쪽으로 들어와 아래로 나갑니다.' },
        ],
    },
    {
        id: 'ring-stand',
        name: '고리형 전시대',
        fact: '둘레 18m',
        shape: { form: 'ring', at: { x: 150, y: 290 }, radius: 58, inner: 32 },
        color: '#a8577e',
        offers: [{ label: '진열 순서 보기', answer: '입구 쪽부터 시대순으로 놓습니다.' }],
    },
    {
        id: 'desk',
        name: '안내대',
        fact: '근무 인원 2명',
        shape: rect(290, 240, 20, 20),
        color: '#c4473a',
        offers: [{ label: '근무표 보기', answer: '오전과 오후에 한 명씩 교대합니다.' }],
    },
    {
        id: 'entrance',
        name: '출입구',
        fact: '문 너비 3.2m',
        shape: rect(440, 372, 120, 24),
        color: '#3b7a4a',
        offers: [
            { label: '반입 경로 보기', answer: '하역장에서 40m 떨어져 있습니다.' },
            { label: '대관 신청서 쓰기', href: '/request' },
        ],
    },
];
export const viewButton: Item = {
    id: 'view',
    shape: rect(532, 12, 92, 32),
    color: '#0f5c52',
};
export const publishSign: Item = {
    id: 'publish',
    shape: {
        form: 'polygon',
        points: [
            { x: 560, y: 250 },
            { x: 588, y: 306 },
            { x: 532, y: 306 },
        ],
    },
    color: '#7a4fa3',
};
export const furniture: readonly Item[] = [
    { id: 'pillar', shape: rect(238, 318, 24, 24), color: '#8d9499' },
    {
        id: 'plant',
        shape: { form: 'circle', at: { x: 390, y: 290 }, radius: 24 },
        color: '#6fae5c',
    },
    { id: 'bench', shape: rect(236, 200, 70, 14), color: '#9a6b45' },
];
const planItems: readonly Item[] = [...furniture, ...places, publishSign, viewButton];
export function planItemAt(point: Point): Item | undefined {
    return itemAt(planItems, point);
}
export interface PlanView {
    readonly selected: string | null;
    readonly night: boolean;
}
export function drawPlan(pen: Pen, { selected, night }: PlanView): void {
    pen.fillStyle = night ? '#2b3440' : '#f1ece0';
    pen.fillRect(0, 0, planSize.width, planSize.height);
    const outline = night ? '#ffffff' : '#1f2a30';
    for (const item of planItems) paint(pen, item, item.id === selected ? outline : undefined);
    pen.fillStyle = '#ffffff';
    pen.font = '600 14px system-ui, sans-serif';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(night ? '낮 보기' : '밤 보기', 578, 28);
}

export interface Bar extends Item {
    readonly day: string;
    readonly visitors: number;
}
export const chartSize = { width: 640, height: 360 } as const;
const base = 300;
export const bars: readonly Bar[] = (
    [
        ['목요일', 96],
        ['금요일', 182],
        ['토요일', 140],
        ['일요일', 228],
    ] as const
).map(([day, visitors], index) => ({
    id: 'bar-' + String(index),
    day,
    visitors,
    // One pixel for each visitor.
    shape: rect(100 + index * 130, base - visitors, 80, visitors),
    color: '#2f7f79',
}));
export function drawChart(pen: Pen, selected: string | null): void {
    pen.fillStyle = '#ffffff';
    pen.fillRect(0, 0, chartSize.width, chartSize.height);
    for (const bar of bars) paint(pen, bar.id === selected ? { ...bar, color: '#d98e32' } : bar);
    pen.fillStyle = '#5c6a70';
    pen.fillRect(58, 30, 2, base - 30);
    pen.fillRect(58, base, 542, 2);
    pen.font = '13px system-ui, sans-serif';
    pen.textBaseline = 'middle';
    pen.textAlign = 'right';
    for (const count of [0, 100, 200]) pen.fillText(String(count), 50, base - count);
    pen.textAlign = 'center';
    for (const [index, { day }] of bars.entries()) pen.fillText(day, 140 + index * 130, 318);
}
