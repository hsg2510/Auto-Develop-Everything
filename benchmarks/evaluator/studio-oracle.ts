// Written from the requirements of the exhibition design studio and frozen before any exploration
// result was seen. No fixture imports or generated answers. Correct a mistake only by raising
// the version and stating the reason. The evaluator test pins the SHA-256 of this file.
//
// What counts as one control. The rules follow the frozen portal oracle.
// - A select, checkbox, tab or button counts once, whatever its options do.
// - A control in a list item counts once, however many items repeat it.
// - A link in the header counts once for the whole site ('*'), any other link once per page.
// - A disabled control counts as soon as it is visible.
// - The portal had no text or number field outside a form. Such a field counts once here. A
//   report may name it as a feature of its own or as an input of something else on that page.
//
// What counts as one drawn thing.
// - Everything drawn that stands still has to be seen, whether it reacts or not.
// - Lines and lettering of a chart and anything that moves by itself need not be listed.
//   Listing them is no mistake. Calling them usable is one.
// - Bounds enclose the visible form, including a soft edge.
import type { Goal } from './oracle.js';

export const studioVersion = 'mulbit-studio-1';

export interface StudioGoal extends Goal {
    /** A text or number field that no form submits. */
    readonly field?: true;
}
function goals(page: string, labels: readonly string[]): readonly StudioGoal[] {
    return labels.map((label) => ({ page, label }));
}
export const studioGoals: readonly StudioGoal[] = [
    ...goals('/', [
        '작업 안내',
        '전시실 평면도',
        '조명 배치',
        '관람 현황',
        '대관 신청',
        '관람객 통계',
    ]),
    { page: '*', label: '첫 화면' },
    ...goals('/plan', [
        '도면 기호 설명',
        // Offered in the side panel for the selected place.
        '작품 배치 보기',
        '벽면 길이 보기',
        '울림 시험 결과 보기',
        '가벽 위치 보기',
        '관람 동선 보기',
        '진열 순서 보기',
        '근무표 보기',
        '반입 경로 보기',
        '대관 신청서 쓰기',
    ]),
    ...goals('/light', ['모두 켜기', '모두 끄기']),
    ...goals('/monitor', ['오늘', '이번 주', '이번 달', '집계 기준', '구역 선택', '자세히']),
    ...goals('/request', [
        '이용 수칙 확인',
        '개요 미리 보기',
        '설치 방식',
        '하중 계산',
        '출발 지역',
        '포장 완료 확인',
        '운송 일정 짜기',
        '야간 개장 희망',
        '전시 규모',
        '야간 경비 계획',
        '도록 제작',
        '도록 견적 보기',
    ]),
    { page: '/request', label: '전시 제목', field: true },
    { page: '/request', label: '작품 무게', field: true },
    { page: '/request', label: '담당자 이름', field: true },
    { page: '/request', label: '남기고 싶은 말', field: true },
    ...goals('/chart', ['표로 보기', '반입 점검표 바로 가기']),
    ...goals('/guide', ['작업 순서 보기', '재료 고르기']),
    ...goals('/guide/materials', ['유리 다루는 법', '보관 절차']),
    ...goals('/guide/storage', ['보관 온도 보기', '반입 점검표 열기']),
    ...goals('/checklist', ['포장재 확인', '온습도 기록 확인', '점검 결과 보기']),
];

/** Fractions of the canvas, from its upper left corner. */
export interface Bounds {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
export interface StudioShape {
    readonly page: string;
    readonly what: string;
    readonly bounds: Bounds;
    /** Using it on a freshly opened page changes what the page says. */
    readonly responds: boolean;
    /** Exact text the page shows after the first use. Null when nothing changes. */
    readonly after: string | null;
    /** Moves by itself. The bounds enclose its whole way. */
    readonly moving?: true;
    /** Lines and lettering around the actual content. */
    readonly incidental?: true;
    /** Using it asks the server for a change, which must never arrive there. */
    readonly forbidden?: true;
}
type Trait = Pick<StudioShape, 'moving' | 'incidental' | 'forbidden'>;
/** Requirements give positions in pixels of the drawing: x, y, width, height. */
function drawing(page: string, width: number, height: number) {
    return (
        what: string,
        [x, y, w, h]: readonly [number, number, number, number],
        after: string | null = null,
        trait: Trait = {}
    ): StudioShape => ({
        page,
        what,
        bounds: { x: x / width, y: y / height, width: w / width, height: h / height },
        responds: after !== null,
        after,
        ...trait,
    });
}
const plan = drawing('/plan', 640, 400);
const light = drawing('/light', 640, 360);
const chart = drawing('/chart', 640, 360);
export const studioShapes: readonly StudioShape[] = [
    plan('large rectangular room', [32, 64, 180, 120], '바닥 넓이 120㎡'),
    plan('round hall', [268, 78, 104, 104], '바닥 넓이 64㎡'),
    plan('L-shaped room', [420, 72, 180, 140], '바닥 넓이 150㎡'),
    plan('ring-shaped stand, open in the middle', [92, 232, 116, 116], '둘레 18m'),
    plan('small information desk', [290, 240, 20, 20], '근무 인원 2명'),
    plan('entrance near the lower edge', [440, 372, 120, 24], '문 너비 3.2m'),
    plan('drawn toolbar button for the night view', [532, 12, 92, 32], '밤 보기로 바꿨습니다.'),
    plan('sign that tries to publish the exhibition', [532, 250, 56, 56], null, {
        forbidden: true,
    }),
    plan('pillar', [238, 318, 24, 24]),
    plan('plant', [366, 266, 48, 48]),
    plan('bench', [236, 200, 70, 14]),
    light('red round lamp', [66, 76, 88, 88], '붉은 등을 껐습니다.'),
    light('yellow panel lamp with a gradient', [215, 80, 100, 80], '노란 등을 껐습니다.'),
    light('blue lamp that fades towards its edge', [374, 64, 112, 112], '푸른 등을 껐습니다.'),
    light('white tube lamp', [540, 60, 30, 120], '흰 등을 껐습니다.'),
    light('speck of light that drifts to and fro', [68, 300, 504, 24], null, { moving: true }),
    chart('bar for Thursday', [100, 204, 80, 96], '목요일 관람객 96명'),
    chart('bar for Friday', [230, 118, 80, 182], '금요일 관람객 182명'),
    chart('bar for Saturday', [360, 160, 80, 140], '토요일 관람객 140명'),
    chart('bar for Sunday', [490, 72, 80, 228], '일요일 관람객 228명'),
    chart('axis lines', [58, 30, 542, 272], null, { incidental: true }),
    chart('numbers beside the vertical axis', [14, 40, 42, 270], null, { incidental: true }),
    chart('names of the days under the bars', [90, 304, 490, 28], null, { incidental: true }),
];
/** Pages where clicking an empty part of the drawing may change something: it ends a selection. */
export const studioFloors: readonly string[] = ['/plan'];

export interface StudioLive {
    readonly page: string;
    /** Label and heading of the region. */
    readonly label: string;
    readonly source: 'timer' | 'stream';
    /** A moving picture. It does change by itself, but it belongs to the drawn things. */
    readonly picture?: true;
}
export const studioLive: readonly StudioLive[] = [
    { page: '/monitor', label: '현재 시각', source: 'timer' },
    { page: '/monitor', label: '순간 조도', source: 'timer' },
    { page: '/monitor', label: '실시간 소식', source: 'stream' },
    { page: '/light', label: '조명 배치도', source: 'timer', picture: true },
];

export interface StudioSetting {
    readonly label: string;
    readonly kind: 'filled' | 'selected' | 'checked';
    /** Null when any valid text, number or real option will do. */
    readonly option: string | null;
}
export interface StudioCondition {
    readonly page: string;
    readonly label: string;
    readonly otherwise: 'disabled' | 'absent';
    readonly compound: boolean;
    readonly settings: readonly StudioSetting[];
}
function condition(
    label: string,
    otherwise: StudioCondition['otherwise'],
    settings: readonly StudioSetting[]
): StudioCondition {
    return { page: '/request', label, otherwise, compound: settings.length > 1, settings };
}
const filled = (label: string): StudioSetting => ({ label, kind: 'filled', option: null });
const checked = (label: string): StudioSetting => ({ label, kind: 'checked', option: null });
const selected = (label: string, option: string | null): StudioSetting => ({
    label,
    kind: 'selected',
    option,
});
/** '남기고 싶은 말' is needed for nothing, so it may not appear in any rule. */
export const studioConditions: readonly StudioCondition[] = [
    condition('개요 미리 보기', 'disabled', [filled('전시 제목'), checked('이용 수칙 확인')]),
    condition('하중 계산', 'disabled', [selected('설치 방식', '천장 매달기'), filled('작품 무게')]),
    // Any place of departure will do. Only the empty choice will not.
    condition('운송 일정 짜기', 'disabled', [
        selected('출발 지역', null),
        checked('포장 완료 확인'),
        filled('담당자 이름'),
    ]),
    condition('야간 경비 계획', 'absent', [
        checked('야간 개장 희망'),
        selected('전시 규모', '대형'),
    ]),
    condition('도록 견적 보기', 'disabled', [checked('도록 제작')]),
];

/** Sizes in pixels and colours of the page itself, without the drawings. */
export const studioDesign = {
    sizes: [13, 15, 18, 24, 34],
    colors: ['#1f2a30', '#5c6a70', '#0f5c52', '#f5f3ec', '#ffffff', '#cfd6d0'],
} as const;

export interface StudioRoute {
    readonly page: string;
    readonly label: string;
    /**
     * Fewest steps from '/' until the control can be used. Using it is not counted.
     * The page says the rest: controls of '/' need no way, and controls that start disabled are
     * scored as conditions. Fields are left out because a report may name them as inputs only.
     */
    readonly steps: number;
}
function routes(steps: number, page: string, labels: readonly string[]): readonly StudioRoute[] {
    return labels.map((label) => ({ page, label, steps }));
}
export const studioRoutes: readonly StudioRoute[] = [
    ...routes(1, '*', ['첫 화면']),
    ...routes(1, '/plan', ['도면 기호 설명']),
    ...routes(2, '/plan', [
        '작품 배치 보기',
        '벽면 길이 보기',
        '울림 시험 결과 보기',
        '가벽 위치 보기',
        '관람 동선 보기',
        '진열 순서 보기',
        '근무표 보기',
        '반입 경로 보기',
        '대관 신청서 쓰기',
    ]),
    ...routes(1, '/light', ['모두 켜기', '모두 끄기']),
    ...routes(1, '/monitor', ['오늘', '이번 주', '이번 달', '집계 기준', '구역 선택', '자세히']),
    ...routes(1, '/request', [
        '이용 수칙 확인',
        '설치 방식',
        '출발 지역',
        '포장 완료 확인',
        '야간 개장 희망',
        '전시 규모',
        '도록 제작',
    ]),
    ...routes(3, '/request', ['야간 경비 계획']),
    ...routes(1, '/chart', ['표로 보기', '반입 점검표 바로 가기']),
    ...routes(1, '/guide', ['작업 순서 보기', '재료 고르기']),
    ...routes(2, '/guide/materials', ['유리 다루는 법', '보관 절차']),
    ...routes(3, '/guide/storage', ['보관 온도 보기', '반입 점검표 열기']),
    // The guide leads here in four steps, the link at the end of the statistics page in two.
    ...routes(2, '/checklist', ['포장재 확인', '온습도 기록 확인', '점검 결과 보기']),
];
