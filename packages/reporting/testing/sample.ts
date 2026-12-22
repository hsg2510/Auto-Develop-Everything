import type {
    ActionSpec,
    Attempt,
    AutonomyView,
    Evidence,
    FeatureRecord,
    InterventionRecord,
    Location,
    ReportView,
    Transition,
    UIState,
} from '@ade/contracts';
import { insight } from './insight.js';

const serviceId = 'svc-taskboard';
const runId = 'run-autonomy';
const origin = 'https://tasks.example.invalid';
const start = 1_797_900_000_000;
const minute = 60_000;
export const markers = ['ade-qwerty-1', 'ade-qwerty-2', 'ade-qwerty-3'] as const;

function action(id: string, name: string, extra: Partial<ActionSpec> = {}): ActionSpec {
    return {
        id,
        kind: 'click',
        name,
        role: 'button',
        context: '',
        disabled: false,
        ambiguous: false,
        sensitive: false,
        ...extra,
    };
}
function evidence(id: string, digit: string, kind: Evidence['kind']): Evidence {
    const sha256 = digit.repeat(64);
    return {
        id,
        serviceId,
        runId,
        kind,
        path: 'evidence/' + sha256 + (kind === 'screenshot' ? '.png' : '.json'),
        sha256,
        bytes: 1200,
        capturedAt: start + minute,
        collector: 'playwright',
        masked: true,
        expiresAt: null,
    };
}
function state(
    id: string,
    template: string,
    heading: string,
    extra: Partial<UIState['observation']> & { role?: string; path?: readonly string[] }
): UIState {
    const { role = 'member', path = [], ...observation } = extra;
    return {
        id,
        template,
        instances: [origin + template],
        evidenceIds: ['e-' + id],
        path,
        role,
        observation: {
            url: origin + template,
            title: '작업판',
            revision: 'r-' + id,
            actions: [],
            dialogs: [],
            headings: [heading],
            summary: heading + ' 화면',
            stable: true,
            network: [],
            access: { kind: 'signed-in' },
            ...observation,
        },
    };
}
const title = action('fill-title', '제목', { kind: 'fill', role: 'textbox', fieldType: 'text' });
const hours = action('fill-hours', '예상 시간', { kind: 'fill', role: 'spinbutton' });
const save = action('save', '저장', { submit: true });
const states: readonly UIState[] = [
    state('home', '/', '작업판', {
        role: 'guest',
        actions: [action('login', '로그인', { role: 'link' })],
        access: { kind: 'login-required', loginUrl: origin + '/login' },
    }),
    state('tasks', '/projects/:id/tasks', '작업 목록', {
        actions: [
            action('new-task', '새 작업'),
            action('delete-task', '삭제', { context: 'row 작업' }),
            action('comment', '댓글 작성', { disabled: true }),
        ],
        notices: ['댓글은 담당자가 있는 작업에만 쓸 수 있습니다.'],
    }),
    state('form', '/projects/:id/tasks', '새 작업 만들기', {
        path: ['new-task'],
        dialogs: ['새 작업 만들기'],
        actions: [title, hours, save],
    }),
    state('admin', '/admin/projects', '프로젝트 관리', {
        actions: [action('new-project', '프로젝트 만들기')],
        access: { kind: 'forbidden' },
    }),
];

function attempt(id: string, actionId: string, from: string, extra: Partial<Attempt>): Attempt {
    return {
        id,
        kind: 'explore',
        actionId,
        from,
        featureId: null,
        effect: 'ui',
        status: 'Observed',
        reason: null,
        startedAt: start + minute,
        evidenceIds: ['e-' + from],
        workerId: 'worker-1',
        epoch: 1,
        role: 'member',
        ...extra,
    };
}
const [kept, uncertain, waiting] = markers;
const attempts: readonly Attempt[] = [
    attempt('try-seed', 'seed', 'home', {
        kind: 'seed',
        from: null,
        effect: 'read',
        role: 'guest',
    }),
    attempt('try-open', 'new-task', 'tasks', { featureId: 'create-task' }),
    attempt('try-title', 'fill-title', 'form', {
        featureId: 'create-task',
        effect: 'input',
        input: { partition: 'valid', value: '작업 ' + kept, marker: kept },
    }),
    attempt('try-save', 'save', 'form', {
        featureId: 'create-task',
        effect: 'create',
        marker: kept,
    }),
    attempt('try-hours', 'fill-hours', 'form', {
        featureId: 'create-task',
        effect: 'input',
        workerId: 'worker-2',
        input: { partition: 'below-minimum', value: '-1' },
    }),
    attempt('try-lost', 'save', 'form', {
        featureId: 'create-task',
        effect: 'create',
        status: 'Unknown',
        reason: 'interrupted',
        marker: uncertain,
        workerId: 'worker-2',
        epoch: 3,
        evidenceIds: [],
    }),
    attempt('try-clean', 'delete-task', 'tasks', {
        kind: 'cleanup',
        featureId: 'delete-task',
        effect: 'delete',
        status: 'Failed',
        reason: 'ownership-unconfirmed',
        marker: waiting,
    }),
    attempt('try-reserved', 'comment', 'tasks', {
        featureId: 'comment',
        effect: 'create',
        status: 'Reserved',
        evidenceIds: [],
    }),
    attempt('try-sending', 'delete-task', 'tasks', {
        featureId: 'delete-task',
        effect: 'delete',
        status: 'Dispatching',
        evidenceIds: [],
    }),
];
function transition(id: string, attemptId: string, to: string, effect: string): Transition {
    const source = attempts.find((a) => a.id === attemptId);
    if (typeof source?.from !== 'string') throw new Error('Unknown attempt');
    const { from, actionId } = source;
    return { id, from, to, attemptId, actionId, effect, evidenceIds: ['e-' + to] };
}

function feature(
    id: string,
    name: string,
    stateId: string,
    actionIds: readonly string[],
    extra: Partial<FeatureRecord> = {}
): FeatureRecord {
    return {
        id,
        name,
        description: name + ' 기능',
        category: '작업 관리',
        context: '',
        aliases: [],
        actionIds,
        stateIds: [stateId],
        levels: ['Discovered'],
        confidence: 0.6,
        verdict: 'UNCHECKED',
        preconditions: ['/projects/:id/tasks'],
        inputs: [],
        constraints: [],
        expectedEffects: [],
        observedEffects: [],
        sideEffects: [],
        evidenceIds: ['e-' + stateId],
        claims: [],
        paths: [actionIds.slice(0, 1)],
        checks: [],
        roles: ['member'],
        ...extra,
    };
}
const features: readonly FeatureRecord[] = [
    feature(
        'create-task',
        '작업 만들기',
        'form',
        ['new-task', 'fill-title', 'fill-hours', 'save'],
        {
            levels: ['Discovered', 'Executed', 'Observed'],
            inputs: ['제목', '예상 시간'],
            constraints: ['예상 시간 최솟값 0'],
            expectedEffects: ['작업 생성'],
            observedEffects: ['+ 작업 ' + kept],
        }
    ),
    feature('delete-task', '작업 삭제', 'tasks', ['delete-task']),
    feature('comment', '댓글 작성', 'tasks', ['comment']),
    feature('new-project', '프로젝트 만들기', 'admin', ['new-project'], {
        preconditions: ['/admin/projects'],
    }),
    feature('login', '로그인', 'home', ['login'], { roles: ['guest'], preconditions: ['/'] }),
];

const tasks: Location = { role: 'member', stateId: 'tasks', path: [] };
const open: Location = {
    role: 'member',
    stateId: 'form',
    path: [{ actionId: 'new-task', from: 'tasks', to: 'form', effect: 'ui' }],
};
function request(
    id: string,
    kind: InterventionRecord['kind'],
    rest: Pick<InterventionRecord, 'reason' | 'guide' | 'condition' | 'affected' | 'recheck'>
): InterventionRecord {
    return {
        id,
        serviceId,
        runId,
        key: [serviceId, 'sandbox', 'primary', id].join('/'),
        kind,
        status: 'Waiting',
        createdAt: start + 4 * minute,
        updatedAt: start + 5 * minute,
        history: [
            {
                at: start + 4 * minute,
                from: null,
                to: 'Waiting',
                actor: 'agent',
                note: '요청을 만들었습니다.',
            },
        ],
        ...rest,
    };
}
const interventions: readonly InterventionRecord[] = [
    {
        ...request('req-login', 'LoginRequired', {
            reason: '작업 목록은 로그인해야 볼 수 있습니다.',
            guide: '전용 창에서 테스트 계정으로 로그인해 주세요.',
            condition: {
                type: 'session',
                role: 'member',
                account: 'primary',
                loginUrl: origin + '/login',
            },
            affected: [{ stateId: 'home', actionId: 'login' }],
            recheck: '작업 목록 화면을 다시 열어 로그인 안내가 없는지 확인합니다.',
        }),
        status: 'Resolved',
        history: [
            {
                at: start + minute,
                from: null,
                to: 'Waiting',
                actor: 'agent',
                note: '로그인 안내를 발견했습니다.',
            },
            {
                at: start + 2 * minute,
                from: 'Waiting',
                to: 'Submitted',
                actor: 'user',
                note: '로그인을 마쳤다고 알렸습니다.',
            },
            {
                at: start + 2 * minute + 500,
                from: 'Submitted',
                to: 'Rechecking',
                actor: 'verifier',
                note: '작업 목록을 다시 열었습니다.',
            },
            {
                at: start + 2 * minute + 900,
                from: 'Rechecking',
                to: 'Resolved',
                actor: 'verifier',
                note: '역할 표시와 로그아웃 버튼을 확인했습니다.',
            },
        ],
    },
    request('req-write', 'UncertainWrite', {
        reason: '작업을 저장하던 중 실행이 끊겨 결과를 알 수 없습니다.',
        guide: `작업 목록에서 ${uncertain} 항목을 찾아 주세요.\n1건이면 그대로 두고 ‘다시 확인’을 선택하세요.\n여러 건이면 하나만 남겨 주세요.`,
        condition: {
            type: 'marker',
            marker: uncertain,
            attemptId: 'try-lost',
            locations: [tasks],
        },
        affected: [
            { stateId: 'form', actionId: 'save' },
            { stateId: 'tasks', actionId: 'delete-task' },
        ],
        recheck: '작업 목록에서 표식이 있는 행의 개수를 셉니다.',
    }),
    request('req-project', 'PermissionRequired', {
        reason: '프로젝트는 조직 소유자만 만들 수 있습니다.',
        guide: '조직 소유자에게 이 계정의 프로젝트 관리 권한을 요청해 주세요.',
        condition: {
            type: 'access',
            location: { role: 'member', stateId: 'admin', path: [] },
            actionId: 'new-project',
        },
        affected: [{ stateId: 'admin', actionId: 'new-project' }],
        recheck: '프로젝트 관리 화면을 다시 엽니다.',
    }),
    {
        ...request('req-assignee', 'DataRequired', {
            reason: '댓글을 쓰려면 담당자가 있는 작업이 필요합니다.',
            guide: '작업 하나에 담당자를 지정해 주세요.',
            condition: { type: 'control', location: tasks, actionId: 'comment' },
            affected: [{ stateId: 'tasks', actionId: 'comment' }],
            recheck: '댓글 작성 버튼이 활성화됐는지 확인합니다.',
        }),
        status: 'Deferred',
    },
    {
        ...request('req-approve', 'ApprovalRequired', {
            reason: '외부로 알림을 보내는 행동은 허용하지 않았습니다.',
            guide: '알림 발송을 시험하려면 권한을 추가해 주세요.',
            condition: { type: 'permission', effect: 'external' },
            affected: [],
            recheck: '실행 정책을 다시 읽습니다.',
        }),
        status: 'Cancelled',
    },
];

const autonomy: AutonomyView = {
    status: 'Waiting',
    mode: 'autonomous',
    login: { role: 'member', account: 'primary', policy: 'auto' },
    sessions: [
        {
            id: 'session-1',
            role: 'member',
            account: 'primary',
            status: 'Valid',
            method: 'user',
            signals: ['protected-page-open', 'logout-visible', 'account-label-visible'],
            verifiedAt: start + 3 * minute,
            expiresAt: start + 480 * minute,
        },
        {
            id: 'session-0',
            role: 'member',
            account: 'primary',
            status: 'Expired',
            method: 'saved',
            signals: [],
            verifiedAt: start,
            expiresAt: null,
        },
    ],
    interventions,
    requirements: [
        {
            id: 'need-task',
            role: 'member',
            stateId: 'tasks',
            actionId: 'delete-task',
            subject: '삭제할 작업',
            basis: '목록에 행이 있어야 삭제 버튼이 나타납니다.',
            evidenceIds: ['e-tasks'],
            status: 'Satisfied',
            source: 'synthetic',
            resourceId: 'data-task',
            requestId: null,
        },
        {
            id: 'need-assignee',
            role: 'member',
            stateId: 'tasks',
            actionId: 'comment',
            subject: '담당자가 있는 작업',
            basis: '댓글 작성 버튼이 비활성 상태이고 화면에 담당자 안내가 있습니다.',
            evidenceIds: ['e-tasks'],
            status: 'Requested',
            source: null,
            resourceId: null,
            requestId: 'req-assignee',
        },
        {
            id: 'need-project',
            role: 'member',
            stateId: 'admin',
            actionId: null,
            subject: '프로젝트',
            basis: '빈 목록 안내',
            evidenceIds: [],
            status: 'Unsatisfiable',
            source: null,
            resourceId: null,
            requestId: null,
        },
    ],
    resources: [
        {
            id: 'data-task',
            serviceId,
            runId,
            role: 'member',
            kind: '작업',
            marker: kept,
            attemptId: 'try-save',
            createdAt: start + 3 * minute,
            basis: '저장 뒤 표식이 있는 행이 1건 새로 보였습니다.',
            evidenceIds: ['e-tasks', 'e-shot'],
            location: tasks,
            appearance: '작업 ' + kept + ' · 담당자 없음',
            dependsOn: [],
            cleanup: { status: 'Pending', reason: null, attemptIds: [], updatedAt: start },
        },
        {
            id: 'data-comment',
            serviceId,
            runId,
            role: 'member',
            kind: '댓글',
            marker: waiting,
            attemptId: 'try-save',
            createdAt: start + 4 * minute,
            basis: '등록 뒤 표식이 있는 댓글을 확인했습니다.',
            evidenceIds: ['e-form'],
            location: open,
            appearance: '댓글 ' + waiting,
            dependsOn: ['data-task'],
            cleanup: {
                status: 'Blocked',
                reason: 'ownership-unconfirmed',
                attemptIds: ['try-clean'],
                updatedAt: start + 6 * minute,
            },
        },
    ],
    unresolvedWrites: ['try-lost', 'try-sending'],
    workers: [
        {
            id: 'worker-1',
            roles: ['guest', 'member'],
            tasks: 18,
            attempts: 41,
            discoveries: 12,
            stale: 0,
            startedAt: start,
            stoppedAt: start + 8 * minute,
        },
        {
            id: 'worker-2',
            roles: ['member'],
            tasks: 9,
            attempts: 22,
            discoveries: 3,
            stale: 1,
            startedAt: start,
            stoppedAt: null,
        },
    ],
    recoveries: [
        {
            id: 'recovery-1',
            at: start + 6 * minute,
            cause: 'interrupted',
            checkpointSeq: 40,
            replayed: 7,
            discarded: ['체크포인트 #60 · 해시 불일치'],
            reconciled: [
                {
                    attemptId: 'try-reserved',
                    outcome: 'not-dispatched',
                    marker: null,
                    reason: 'not-dispatched',
                },
                {
                    attemptId: 'try-lost',
                    outcome: 'unresolved',
                    marker: uncertain,
                    reason: '표식이 있는 행을 찾지 못했습니다.',
                },
            ],
        },
        {
            id: 'recovery-2',
            at: start + 7 * minute,
            cause: 'paused',
            checkpointSeq: null,
            replayed: 55,
            discarded: [],
            reconciled: [],
        },
    ],
    experiments: [
        {
            id: 'experiment-low',
            stateId: 'form',
            actionId: 'fill-hours',
            field: '예상 시간',
            constraint: 'min=0',
            partition: 'below-minimum',
            expected: 'reject',
            outcome: 'accepted',
            attemptId: 'try-hours',
            evidenceIds: ['e-form'],
        },
        {
            id: 'experiment-title',
            stateId: 'form',
            actionId: 'fill-title',
            field: '제목',
            constraint: 'required',
            partition: 'valid',
            expected: 'accept',
            outcome: 'accepted',
            attemptId: 'try-title',
            evidenceIds: [],
        },
        {
            id: 'experiment-long',
            stateId: 'form',
            actionId: 'fill-title',
            field: '제목',
            constraint: 'maxlength=40',
            partition: 'too-long',
            expected: 'reject',
            outcome: 'inconclusive',
            attemptId: 'try-title',
            evidenceIds: [],
        },
    ],
    plans: [
        {
            id: 'plan-create',
            goal: '작업을 만들고 목록에서 확인',
            origin: 'rule',
            role: 'member',
            requires: [],
            steps: [
                {
                    actionId: 'fill-title',
                    stateId: 'form',
                    name: '제목 입력',
                    effect: 'input',
                    expect: '저장 버튼 활성화',
                },
                {
                    actionId: 'save',
                    stateId: 'form',
                    name: '저장',
                    effect: 'create',
                    expect: '목록에 새 행 표시',
                },
            ],
            status: 'Completed',
            cursor: 2,
            reason: null,
        },
        {
            id: 'plan-comment',
            goal: '만든 작업에 댓글 작성',
            origin: 'model',
            role: 'member',
            requires: ['need-assignee'],
            steps: [
                {
                    actionId: 'new-task',
                    stateId: 'tasks',
                    name: '작업 열기',
                    effect: 'ui',
                    expect: '상세 화면',
                },
                {
                    actionId: 'comment',
                    stateId: null,
                    name: '댓글 작성',
                    effect: 'create',
                    expect: '댓글 목록에 새 항목',
                },
            ],
            status: 'Blocked',
            cursor: 1,
            reason: 'awaiting-data',
        },
    ],
    hypotheses: [
        {
            id: 'guess-hours',
            origin: 'rule',
            stateId: 'form',
            actionId: 'fill-hours',
            entity: '작업',
            rule: '예상 시간은 0 이상이어야 합니다.',
            status: 'Refuted',
            evidenceIds: ['e-form'],
        },
        {
            id: 'guess-owner',
            origin: 'inference',
            stateId: 'tasks',
            actionId: 'comment',
            entity: '댓글',
            rule: '담당자가 있는 작업에만 속합니다.',
            status: 'Proposed',
            evidenceIds: [],
        },
    ],
    amendments: [{ at: start + 5 * minute, effect: 'create', change: 'grant' }],
};

/** A waiting run that touches every autonomy section with consistent references. */
export const sampleView: ReportView = {
    insight,
    schemaVersion: 2,
    revision: 64,
    serviceId,
    runId,
    url: origin + '/',
    profile: 'standard',
    strategy: 'mixed',
    scope: {
        serviceId,
        origin,
        role: 'guest',
        isolated: true,
        allow: ['read', 'ui', 'input', 'create'],
        environment: 'sandbox',
        ai: true,
        screenshots: true,
        policyVersion: 2,
    },
    run: {
        version: 1,
        serviceId,
        runId,
        seq: 64,
        used: 63,
        aiCalls: 9,
        stagnant: 4,
        startedAt: start,
        stopReason: null,
        limits: {
            maxActions: 3000,
            maxAi: 300,
            maxDepth: 20,
            maxDurationMs: 60 * minute,
            stagnation: 200,
            workers: 2,
        },
        lifecycle: {
            status: 'Waiting',
            activeMs: 8 * minute + 12_000,
            activeSince: null,
            resumes: 2,
        },
    },
    durationMs: 95 * minute,
    partial: true,
    diagnostics: [],
    features,
    relations: [
        { from: 'create-task', to: 'delete-task', kind: 'ENABLES', basis: 'save' },
        { from: 'login', to: 'create-task', kind: 'LEADS_TO', basis: 'home → tasks' },
    ],
    states,
    transitions: [
        transition('t-open', 'try-open', 'form', '+ 새 작업 만들기'),
        transition('t-save', 'try-save', 'tasks', '+ 작업 ' + kept),
        transition('t-hours', 'try-hours', 'form', ''),
    ],
    attempts,
    evidence: [
        evidence('e-home', '1', 'snapshot'),
        evidence('e-tasks', '2', 'snapshot'),
        evidence('e-form', '3', 'snapshot'),
        evidence('e-admin', '4', 'snapshot'),
        evidence('e-shot', '5', 'screenshot'),
    ],
    scenarios: [
        {
            id: 'route-form',
            goal: '새 작업 만들기',
            preconditions: [],
            actionIds: ['new-task'],
            stateId: 'form',
            effect: '+ 새 작업 만들기',
        },
    ],
    pending: [
        { stateId: 'tasks', actionId: 'comment', reason: 'awaiting-request' },
        { stateId: 'admin', actionId: 'new-project', reason: 'forbidden' },
        { stateId: 'form', actionId: 'save', reason: 'write-frozen' },
        { stateId: 'tasks', actionId: 'delete-task', reason: 'ownership-unconfirmed' },
        { stateId: 'home', actionId: 'login', reason: 'custom-code' },
    ],
    discoveries: [],
    autonomy,
};
