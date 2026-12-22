export interface Option {
    readonly value: string;
    readonly label: string;
}

export const TOOL_KINDS: readonly Option[] = [
    { value: 'wood', label: '목공' },
    { value: 'power', label: '전동' },
    { value: 'measure', label: '측정' },
];
export const LOAN_PERIODS: readonly Option[] = [
    { value: '3', label: '사흘' },
    { value: '7', label: '한 주' },
    { value: '14', label: '두 주' },
];
export const BENCHES: readonly Option[] = [
    { value: 'wood', label: '목공 작업대' },
    { value: 'sewing', label: '재봉 작업대' },
    { value: 'metal', label: '금속 작업대' },
];
export const SLOTS: readonly Option[] = [
    { value: 'morning', label: '오전' },
    { value: 'afternoon', label: '오후' },
    { value: 'evening', label: '저녁' },
];
export const REPAIR_KINDS: readonly Option[] = [
    { value: 'chair', label: '의자' },
    { value: 'lamp', label: '조명' },
    { value: 'bicycle', label: '자전거' },
];
export const WOODS: readonly Option[] = [
    { value: 'pine', label: '소나무' },
    { value: 'oak', label: '참나무' },
    { value: 'birch', label: '자작나무' },
    { value: 'walnut', label: '호두나무' },
];
export const THICKNESSES: readonly Option[] = [
    { value: '12', label: '12mm' },
    { value: '18', label: '18mm' },
    { value: '24', label: '24mm' },
    { value: '30', label: '30mm' },
];
export const NOTICE_WAYS: readonly Option[] = [
    { value: 'app', label: '앱 알림' },
    { value: 'card', label: '엽서' },
];
