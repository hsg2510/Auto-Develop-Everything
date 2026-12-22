import type { Insight } from '@ade/contracts';

const proof = { attemptIds: ['try-open'], evidenceIds: ['e-tasks'] };
const view = { width: 1280, height: 720, scale: 1 };
const drawn = {
    stateId: 'tasks',
    surface: '작업 배치도',
    technique: '2d',
    kind: 'shape',
    area: { x: 0.12, y: 0.2, width: 0.3, height: 0.4 },
    tone: '#3a7bd5',
} as const;
const options = { actionId: 'fill-title', name: '제목', kind: 'filled', value: null } as const;
const hours = {
    actionId: 'fill-hours',
    name: '예상 시간',
    kind: 'selected',
    value: '4시간',
} as const;

/** Refers to the states, attempts, features and evidence of the sample view. */
export const insight: Insight = {
    visuals: [
        {
            ...drawn,
            ...proof,
            actionId: 'v_waiting',
            featureId: null,
            name: '노란 도형 (80%, 30%)',
            area: { x: 0.7, y: 0.2, width: 0.2, height: 0.2 },
            tone: '#d9a441',
            status: 'Candidate',
            effects: [],
            reason: 'permission-unknown',
            attemptIds: [],
        },
        {
            ...drawn,
            ...proof,
            actionId: 'v_open',
            featureId: 'create-task',
            name: '파란 도형 (27%, 40%)',
            status: 'Confirmed',
            effects: ['+ 3번 작업대 선택'],
            reason: null,
        },
        {
            ...drawn,
            ...proof,
            actionId: 'v_floor',
            featureId: null,
            name: '빈 영역',
            kind: 'blank',
            technique: 'webgl',
            status: 'Inert',
            effects: [],
            reason: null,
        },
    ],
    live: [
        {
            name: '남은 시간',
            source: 'timer',
            change: 'replace',
            template: '/projects/:id/tasks',
            role: 'member',
            stateIds: ['tasks', 'form'],
        },
        {
            name: '새 소식',
            source: 'stream',
            change: 'append',
            template: '/',
            role: 'guest',
            stateIds: ['home'],
        },
    ],
    conditions: [
        {
            id: 'rule-save',
            actionId: 'save',
            featureId: 'create-task',
            name: '저장',
            template: '/projects/:id/tasks',
            role: 'member',
            otherwise: 'disabled',
            factors: [options, hours],
            status: 'Supported',
            reproduced: true,
            trials: [
                { without: null, available: true, stateIds: ['form'], ...proof },
                { without: 'fill-title', available: false, stateIds: ['form'], ...proof },
                { without: 'fill-hours', available: false, stateIds: ['form'], ...proof },
                {
                    without: 'fill-hours',
                    instead: '1시간',
                    available: false,
                    stateIds: ['form'],
                    ...proof,
                },
            ],
        },
    ],
    entities: [
        {
            id: 'entity-task',
            name: '작업',
            fields: [
                {
                    actionId: 'fill-title',
                    name: '제목',
                    type: 'text',
                    required: true,
                    options: [],
                    rules: [
                        {
                            rule: '제목: 40자 이하 (maxlength=40)',
                            status: 'Supported',
                            evidenceIds: ['e-form'],
                        },
                    ],
                },
                {
                    actionId: 'fill-hours',
                    name: '예상 시간',
                    type: 'select',
                    required: false,
                    options: ['1시간', '4시간'],
                    rules: [],
                },
            ],
            operations: [
                { effect: 'create', featureId: 'create-task', name: '작업 만들기', observed: true },
                { effect: 'delete', featureId: 'delete-task', name: '작업 삭제', observed: false },
            ],
            guesses: ['작업은 프로젝트에 속한 것으로 보입니다.'],
            evidenceIds: ['e-form'],
        },
    ],
    designs: [
        {
            view,
            language: 'ko',
            stateIds: ['tasks', 'form'],
            typography: [
                {
                    value: {
                        role: 'body',
                        family: 'Pretendard',
                        size: 15,
                        weight: 400,
                        lineHeight: 24,
                        color: '#1f2933',
                    },
                    uses: 41,
                },
                {
                    value: {
                        role: 'heading',
                        family: 'Pretendard',
                        size: 28,
                        weight: 700,
                        lineHeight: null,
                        color: '#1f2933',
                    },
                    uses: 3,
                },
            ],
            colors: [
                { value: { paints: 'text', color: '#1f2933' }, uses: 44 },
                { value: { paints: 'background', color: '#3a7bd5' }, uses: 6 },
            ],
            spacing: [
                { value: 8, uses: 30 },
                { value: 16, uses: 12 },
            ],
            radii: [{ value: 6, uses: 9 }],
            motions: [{ value: 'background-color 150ms', uses: 6 }],
        },
    ],
    routes: [
        {
            featureId: 'delete-task',
            role: 'member',
            steps: [{ stateId: 'tasks', actionId: 'delete-task', name: '삭제' }],
            discovered: 1,
            walked: true,
        },
        {
            featureId: 'create-task',
            role: 'member',
            steps: [
                { stateId: 'tasks', actionId: 'new-task', name: '새 작업' },
                { stateId: 'form', actionId: 'save', name: '저장' },
            ],
            discovered: 5,
            walked: false,
        },
    ],
};
