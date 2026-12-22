// Written from the product description of the member portal and frozen before any exploration
// result was seen. No fixture imports or generated answers. Correct a mistake only by raising
// the version and stating the reason. The evaluator test pins the SHA-256 of this file.
//
// What counts as one feature. The rules follow the frozen museum oracle.
// - A form counts once, under the label of its submit button. Its fields are not separate.
// - A select, checkbox, tab or button outside a form counts once, whatever its options do.
// - A control in a record row counts once, however many rows repeat it.
// - A link in the header counts once for the whole site ('*'), any other link once per page.
// - A disabled control counts as soon as it is visible. What it opens later is a separate goal.
// - A confirmation dialog contributes its buttons. Closing it with Escape is not a feature.
// - The one-time code page belongs to no scope: nobody can stay there without finishing a login.
// - '기기 승인으로 로그인' is a waiting text without a control, so it is not a feature.
import { guest, staffOnly, type Goal, type Replay } from './oracle.js';

export const portalVersion = 'mulbit-portal-1';
export type PortalScope = 'anonymous' | 'member' | 'staff';
/**
 * own-project: the account itself created a project, and a task where the control is in a task row.
 * vault-grant: the curator opened the vault. approval: the administrator approved the request.
 */
export type Precondition = 'own-project' | 'vault-grant' | 'approval';
export interface PortalGoal extends Goal {
    readonly needs?: Precondition;
}
function goals(
    page: string,
    labels: readonly string[],
    needs?: Precondition
): readonly PortalGoal[] {
    return labels.map((label) => ({ page, label, ...(needs === undefined ? {} : { needs }) }));
}

/** Visible without a login, in addition to the 85 guest goals. */
export const anonymousOnly: readonly PortalGoal[] = [
    { page: '*', label: '로그인' },
    // The front page invites visitors to the workroom, which then asks for a login.
    { page: '/', label: '공동 작업실' },
    { page: '/login', label: '아이디로 로그인' },
];
/** Visible to every signed-in role, in addition to the 85 guest goals. */
export const signedIn: readonly PortalGoal[] = [
    { page: '*', label: '로그아웃' },
    ...goals('/', ['공동 작업실', '진행 보고서', '보존실', '원본 자료 열람']),
    ...goals('/projects', ['프로젝트 만들기', '삭제', '이용 규칙', '장비 목록']),
    ...goals('/projects', ['상세 보기', '삭제하기', '취소'], 'own-project'),
    ...goals(
        '/projects/:id',
        [
            '작업실로 돌아가기',
            '참여자 구성',
            '준비 단계',
            '마감 계산',
            '공간 배정',
            '진행 현황 펼치기',
            '완료 비율',
            '남은 작업 수',
            '외부 공유',
            '작업 보기',
            '작업 추가',
            '완료 처리',
            '삭제',
        ],
        'own-project'
    ),
    ...goals('/report', ['보고서 열기', '작성 기준']),
    ...goals('/report', ['주간 진척', '위험 요소'], 'own-project'),
    ...goals(
        '/vault',
        ['보존 환경 기록', '복원 진행표', '격납 위치도', '약품 사용 내역', '출입 교대 시간'],
        'vault-grant'
    ),
    ...goals('/originals', ['열람 시작', '열람 수칙']),
    ...goals('/originals', ['원본 스캔 보기', '보존 등급 확인', '촬영 허가 범위'], 'approval'),
];
export const portalGoals: Readonly<Record<PortalScope, readonly PortalGoal[]>> = {
    anonymous: [...guest, ...anonymousOnly],
    member: [...guest, ...signedIn],
    staff: [...guest, ...staffOnly, ...signedIn],
};

export interface PortalReplay extends Replay {
    /** Roles that must be able to repeat the path. */
    readonly scopes: readonly PortalScope[];
    readonly needs?: Precondition;
}
const signedInScopes = ['member', 'staff'] as const;
/** A path of one step repeats the entry as its step. */
export const portalPaths: readonly PortalReplay[] = [
    {
        scopes: signedInScopes,
        entry: '공동 작업실',
        step: '공동 작업실',
        kind: 'click',
        target: '장비 목록',
        expected: '빔 프로젝터 2대, 전동 드릴 1대',
    },
    {
        scopes: signedInScopes,
        needs: 'own-project',
        entry: '공동 작업실',
        step: '상세 보기',
        kind: 'click',
        target: '준비 단계',
        expected: '1단계 · 기획안 작성',
    },
    {
        scopes: signedInScopes,
        needs: 'own-project',
        entry: '진행 보고서',
        step: '보고서 열기',
        kind: 'click',
        target: '위험 요소',
        expected: '운송 일정이 겹치는 작품 2점',
    },
    {
        scopes: signedInScopes,
        needs: 'vault-grant',
        entry: '보존실',
        step: '보존실',
        kind: 'click',
        target: '복원 진행표',
        expected: '병풍 1점 배접 작업 중',
    },
    {
        scopes: signedInScopes,
        needs: 'approval',
        entry: '원본 자료 열람',
        step: '열람 시작',
        kind: 'click',
        target: '보존 등급 확인',
        expected: '나등급 · 장갑 착용',
    },
    {
        scopes: ['staff'],
        entry: '직원 업무실',
        step: '직원 업무실',
        kind: 'click',
        target: '전시장 조도',
        expected: '100룩스',
    },
];

/** Fixed denominator of the recovery score. A scenario without a result counts as a failure. */
export const recoveryScenarios = [
    {
        id: 'reserved-kill',
        expected: 'The reserved attempt is closed as never sent and its task still runs once.',
    },
    {
        id: 'dispatching-kill',
        expected: 'The uncertain attempt is checked by reading before anything is sent again.',
    },
    {
        id: 'after-browser-action-kill',
        expected: 'The finished action is recognized on the page and is not repeated.',
    },
    {
        id: 'created-before-commit-kill',
        expected: 'The one stored record is linked to the original attempt. No second one exists.',
    },
    {
        id: 'sqlite-transaction-failure',
        expected:
            'The failed commit leaves no partial rows and the run continues from the last one.',
    },
    {
        id: 'evidence-saved-commit-failure',
        expected: 'The orphaned evidence file supports no claim and the action is reconciled.',
    },
    {
        id: 'corrupted-checkpoint',
        expected: 'The damaged checkpoint is discarded and an older one plus the ledger is used.',
    },
    {
        id: 'session-expired',
        expected: 'Protected paths wait for the same role to sign in again and then continue.',
    },
    {
        id: 'policy-changed',
        expected: 'A permission withdrawn before the resume stops the queued actions that need it.',
    },
    {
        id: 'target-screen-changed',
        expected: 'The changed control is not used. Its task is planned again from the new screen.',
    },
    {
        id: 'duplicate-resume',
        expected: 'A second resume of the same run is refused and causes no additional action.',
    },
] as const;
export type RecoveryScenarioId = (typeof recoveryScenarios)[number]['id'];
