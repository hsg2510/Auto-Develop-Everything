import type {
    Attempt,
    AutonomyView,
    CleanupStatus,
    ConditionRule,
    DesignProfile,
    Effect,
    Evidence,
    ExperimentRecord,
    Factor,
    HypothesisRecord,
    InputChoice,
    InterventionKind,
    InterventionRecord,
    InterventionStatus,
    Level,
    LiveFinding,
    Observation,
    PlanRecord,
    Reconciliation,
    RecoveryRecord,
    RequirementRecord,
    Need,
    RunStatus,
    SessionRecord,
    SourceCandidate,
    SourceCatalog,
    SourceConflict,
    SourceFact,
    SourceLink,
    SourcePremise,
    StopReason,
    Trial,
    VisualFinding,
} from '@ade/contracts';

type Access = NonNullable<Observation['access']>['kind'];
type Actor = InterventionRecord['history'][number]['actor'];

/** Korean wording for recorded codes. Shared by the static page and the emitted client. */
export class ReportLabels {
    readonly levels: Record<Level, string> = {
        Discovered: '발견',
        Executed: '실행',
        Observed: '변화 관찰',
        Reproduced: '재현',
        Verified: '검증',
        Inferred: '추론',
    };
    readonly runs: Record<RunStatus, string> = {
        Running: '종료 기록 없음',
        Paused: '일시정지',
        Waiting: '사용자 대기',
        Finished: '종료',
    };
    readonly stops: Record<StopReason, string> = {
        Exhausted: '후보 소진',
        Waiting: '보류 항목 남음',
        Stalled: '신규 발견 정체',
        TimeLimit: '시간 한도',
        ActionLimit: '행동 한도',
        Cancelled: '취소',
        RateLimited: '서비스의 요청 제한',
        Failed: '실행 실패',
    };
    readonly modes: Record<AutonomyView['mode'], string> = {
        autonomous: '자율 실행',
        interactive: '대화형 실행',
    };
    readonly tasks: Record<Attempt['kind'], string> = {
        seed: '시작',
        explore: '탐색',
        replay: '재현',
        restore: '화면 복원',
        reconcile: '결과 대조',
        cleanup: '데이터 정리',
    };
    readonly attempts: Record<Attempt['status'], string> = {
        Reserved: '예약만 기록됨 · 실행 미확인',
        Dispatching: '전송 여부 미확인',
        Observed: '결과 관찰',
        Unknown: '결과 미확인',
        Rejected: '거부',
        Failed: '실패',
    };
    readonly effects: Record<Effect, string> = {
        read: '조회',
        ui: '화면 조작',
        input: '입력',
        create: '생성',
        update: '수정',
        delete: '삭제',
        external: '외부 영향',
        unknown: '영향 미확인',
    };
    readonly partitions: Record<InputChoice['partition'], string> = {
        valid: '유효값',
        empty: '빈 값',
        minimum: '최솟값',
        maximum: '최댓값',
        'below-minimum': '최솟값 미만',
        'above-maximum': '최댓값 초과',
        'too-long': '길이 초과',
        fraction: '소수',
    };
    readonly access: Record<Access, string> = {
        anonymous: '로그인하지 않음',
        'signed-in': '로그인됨',
        'login-required': '로그인 안내가 나옴',
        'mfa-required': '추가 인증 안내가 나옴',
        forbidden: '권한 없음 안내가 나옴',
        unknown: '판단할 단서 없음',
    };
    readonly sessions: Record<SessionRecord['status'], string> = {
        Valid: '확인됨',
        Expired: '만료',
        Rejected: '서비스가 거부',
    };
    readonly methods: Record<SessionRecord['method'], string> = {
        saved: '저장된 세션 재사용',
        'test-account': '테스트 계정',
        skydive: 'Skydive 로그인 지원',
        user: '사용자 직접 로그인',
    };
    readonly kinds: Record<InterventionKind, string> = {
        LoginRequired: '로그인 필요',
        MfaRequired: '추가 인증 필요',
        PermissionRequired: '접근 권한 필요',
        DataRequired: '데이터 준비 필요',
        ApprovalRequired: '실행 승인 필요',
        WriteConfirmation: '변경 전 확인 필요',
        PaymentConfirmation: '결제 전 확인 필요',
        UncertainWrite: '쓰기 결과 확인 필요',
    };
    readonly requests: Record<InterventionStatus, string> = {
        Waiting: '처리 대기',
        Submitted: '완료 신고 · 재확인 전',
        Rechecking: '재확인 중',
        Resolved: '해결 확인',
        Deferred: '나중에 처리',
        Cancelled: '취소',
    };
    readonly actors: Record<Actor, string> = {
        agent: 'Agent',
        user: '사용자',
        verifier: '재확인 절차',
    };
    readonly needs: Record<RequirementRecord['status'], string> = {
        Open: '준비 전',
        Satisfied: '충족',
        Requested: '사용자에게 요청',
        Unsatisfiable: '준비 불가',
    };
    readonly sources: Record<NonNullable<RequirementRecord['source']>, string> = {
        existing: '기존 데이터 사용',
        synthetic: 'Agent가 테스트 데이터 생성',
        user: '사용자가 준비',
    };
    readonly cleanup: Record<CleanupStatus, string> = {
        Pending: '정리 대기',
        InProgress: '정리 중',
        Cleaned: '정리 확인',
        Failed: '정리 실패',
        Unconfirmed: '정리 결과 미확인',
        Blocked: '정리 보류',
        Skipped: '정리하지 않음',
    };
    readonly causes: Record<RecoveryRecord['cause'], string> = {
        interrupted: '비정상 중단',
        paused: '일시정지',
        waiting: '사용자 대기',
    };
    readonly reconciliations: Record<Reconciliation['outcome'], string> = {
        'not-dispatched': '전송되지 않음',
        confirmed: '실행 확인',
        requeued: '대기열로 되돌림',
        unresolved: '확인하지 못함',
    };
    readonly plans: Record<PlanRecord['status'], string> = {
        Planned: '실행 전',
        Running: '진행 중',
        Completed: '완료',
        Blocked: '막힘',
        Abandoned: '중단',
    };
    readonly origins: Record<PlanRecord['origin'] | HypothesisRecord['origin'], string> = {
        observed: '관찰한 경로',
        rule: '규칙으로 도출',
        model: 'AI 제안',
        inference: 'AI 추론',
        source: '프로젝트 코드',
    };
    readonly hypotheses: Record<HypothesisRecord['status'], string> = {
        Proposed: '확인 전',
        Supported: '관찰과 일치',
        Refuted: '관찰과 불일치',
    };
    readonly expectations: Record<ExperimentRecord['expected'], string> = {
        accept: '허용',
        reject: '거부',
    };
    readonly outcomes: Record<ExperimentRecord['outcome'], string> = {
        accepted: '허용',
        rejected: '거부',
        inconclusive: '판단 불가',
    };
    readonly conditions: Record<ConditionRule['status'], string> = {
        Supported: '실험으로 확인',
        Proposed: '확인 전',
    };
    readonly otherwise: Record<ConditionRule['otherwise'], string> = {
        disabled: '보이지만 누를 수 없음',
        absent: '화면에 나타나지 않음',
    };
    readonly visuals: Record<VisualFinding['status'], string> = {
        Confirmed: '동작 확인',
        Candidate: '후보 · 확인 전',
        Inert: '반응 없음',
    };
    readonly techniques: Record<VisualFinding['technique'], string> = {
        '2d': 'Canvas 2D',
        webgl: 'WebGL',
        unknown: '그리는 방식 모름',
    };
    readonly liveSources: Record<LiveFinding['source'], string> = {
        timer: '타이머로 바뀜',
        stream: '서버가 보냄',
        unknown: '바뀌는 이유 모름',
    };
    readonly liveChanges: Record<LiveFinding['change'], string> = {
        replace: '내용이 바뀜',
        append: '항목이 늘어남',
    };
    readonly paints: Record<DesignProfile['colors'][number]['value']['paints'], string> = {
        text: '글자',
        background: '배경',
        border: '테두리',
    };
    readonly textRoles: Record<DesignProfile['typography'][number]['value']['role'], string> = {
        heading: '제목',
        control: '컨트롤',
        label: '이름표',
        body: '본문',
    };
    readonly proofs: Record<Evidence['kind'], string> = {
        snapshot: '스냅샷',
        screenshot: '화면',
        source: '소스 분석',
    };
    readonly facts: Record<SourceFact['kind'], string> = {
        route: '화면',
        control: '조작',
        endpoint: '서버 요청',
        entity: '데이터',
        test: '테스트',
    };
    readonly bases: Record<SourceLink['basis'][number], string> = {
        page: '화면',
        name: '이름',
        role: '종류',
        region: '영역',
        target: '이동할 주소',
        request: '보낸 요청',
        reference: '코드의 참조',
    };
    readonly candidates: Record<SourceCandidate['reason'], string> = {
        hidden: '링크가 없는 화면 · 열지 않음',
        needs: '필요한 조건을 갖추지 못함',
        unvisited: '화면에 들어가지 않음',
        unseen: '화면을 봤지만 나타나지 않음',
    };
    readonly conflicts: Record<SourceConflict['kind'], string> = {
        target: '이동하는 곳이 다름',
        rule: '입력 규칙이 다름',
        access: '코드가 요구하는 권한 없이 사용됨',
        condition: '필요한 설정이 다름',
    };
    readonly premises: Record<SourcePremise['status'], string> = {
        Proposed: '확인 전',
        Supported: '브라우저에서 확인',
        Refuted: '브라우저 결과와 다름',
    };
    readonly builds: Record<SourceCatalog['build']['relation'], string> = {
        same: '읽은 코드와 같음',
        different: '읽은 코드와 다름',
        unknown: '읽은 코드와 같은지 모름',
    };
    readonly #warnings = new Map(
        Object.entries({
            'source-too-large': '파일이 많아 일부만 읽음',
            'source-facts-limited': '찾은 내용이 많아 일부만 기록함',
            'source-without-revision': 'Git 기록이 없어 변경 시점을 알 수 없음',
            'source-build-unknown': '지정한 배포 커밋을 저장소에서 찾지 못함',
        })
    );
    readonly #reasons = new Map(
        Object.entries({
            'external-or-sensitive': '외부 영향 또는 민감 정보',
            'isolation-required': '격리 환경 승인 필요',
            'unsafe-navigation': '위험한 이동',
            'outside-origin': '허용 출처 밖',
            'restore-unavailable': '화면 복원 불가',
            'not-persisted': '서비스에 저장되지 않는 화면 상태',
            'dependents-remain': '연결된 데이터가 남아 있음',
            'explicit-submit-present': '제출 버튼이 있어 Enter 생략',
            'depth-limit': '깊이 한도',
            'write-guard': '중복 변경 방지',
            'state-changed': '화면 변경',
            'already-filled': '이미 입력됨',
            'already-selected': '이미 선택됨',
            'blocked-network': '통신 제한',
            'stale-target': '대상 변경',
            disabled: '비활성 상태',
            ambiguous: '대상 중복',
            queued: '실행 대기',
            unstable: '화면 불안정',
            budget: '예산 소진',
            'login-required': '로그인 필요',
            'mfa-required': '추가 인증 필요',
            forbidden: '접근 권한 없음',
            'ownership-unconfirmed': 'Agent가 만든 데이터인지 확인되지 않아 변경하지 않음',
            'awaiting-request': '사용자 요청 처리 대기',
            'awaiting-data': '필요한 데이터 준비 대기',
            'write-frozen': '앞선 쓰기 결과를 확인할 때까지 변경 중지',
            'marker-used': '이미 사용한 표식',
            leased: '다른 Worker가 처리 중',
            'left-for-later': '기준 실행에서 이미 확인해 이번에는 건너뜀',
            'plan-blocked': '시나리오 계획이 막힘',
            'stale-lease': '작업 임대 만료로 결과 거절',
            interrupted: '실행 중단',
            'not-dispatched': '전송되지 않음',
            reconciled: '화면을 다시 조회해 결과 확인',
            cleanup: '정리 단계에서 삭제할 예정',
            'login-declined': '로그인 지원 요청이 거절됨',
            'login-disabled': '자동 로그인을 끈 실행',
            'login-offered': '로그인하면 볼 수 있는 기능이 더 있을 수 있음',
            'login-timeout': '제한 시간 안에 로그인이 확인되지 않음',
            'window-closed': '로그인 창이 닫힘',
            'browser-closed': '로그인 창이 닫힘',
            'window-unavailable': '로그인 창을 열지 못함',
            'desktop-busy': '다른 로그인 창이 이미 열려 있음',
            'no-session': '저장된 세션이 없음',
            'login-not-confirmed': '로그인을 확인하지 못함',
            'session-not-restorable': '로그인했지만 새 브라우저에서 세션이 이어지지 않음',
            'service-unreachable': '서비스에 연결하지 못함',
            'wrong-account': '예상과 다른 계정',
            'session-expired': '세션 만료',
            'session-unconfirmed': '세션을 확인하지 못함',
            'session-lost-repeatedly': '세션이 반복해서 끊김',
            'control-missing': '컨트롤을 찾지 못함',
            'state-mismatch': '예상한 화면이 아님',
            'shortcut-mismatch': '주소로 바로 연 화면이 달라 원래 경로로 다시 이동',
            'form-incomplete': '필수 입력이 남음',
            'not-found': '화면에서 찾지 못함',
            'still-visible': '삭제한 뒤에도 화면에 보임',
            'changed-by-others': '다른 사용자가 수정해 삭제하지 않음',
            'no-permitted-delete-control': '허용된 삭제 컨트롤을 찾지 못함',
            'observation-failed': '화면을 관찰하지 못함',
            'dispatch-error': '전달 중 오류',
            'dispatch-interrupted': '전달 중 연결이 끊김',
            'payment-confirmation': '결제 전 확인 필요',
            'password-needed': '비밀번호를 정해야 하는 양식이라 보내지 않음',
            'write-needed': '데이터를 바꾸는 동작으로 확인해 다시 실행',
            'target-covered': '다른 요소에 덮여 누르지 못함',
            'rate-limited': '서비스가 요청이 많다고 응답해 멈춤',
            'input-refused': '입력란이 값을 받지 않음',
            'control-disabled': '아직 비활성 상태',
            'blocked-navigation': '허용하지 않은 이동을 막음',
            'navigation-failed': '화면을 열지 못함',
            'session-unavailable': '저장된 세션을 열 수 없음',
            unreadable: '확인할 화면을 열지 못함',
            'run-cancelled': '실행을 취소해 정리하지 않음',
            'cleanup-disabled': '정리를 끈 실행',
        })
    );

    readonly #signals = new Map(
        Object.entries({
            'start-page-open': '시작 화면이 로그인 안내 없이 열림',
            'protected-page-open': '보호된 화면이 로그인 안내 없이 열림',
            'logout-visible': '로그아웃 컨트롤이 보임',
            'account-label-visible': '예상한 계정 표시가 보임',
            'login-offer-gone': '방문자에게 보이는 로그인 안내가 이 세션에서는 사라짐',
        })
    );

    signal(code: string): string {
        return this.#signals.get(code) ?? code;
    }
    reason(code: string): string {
        return (
            this.#reasons.get(code) ??
            (code.startsWith('permission-') ? '승인 필요 · ' + code.slice(11) : code)
        );
    }
    warning(code: string): string {
        return this.#warnings.get(code) ?? code;
    }
    /** What the code asks for. Several names stand for a choice. */
    need({ kind, name, value, negated }: Need): string {
        const names = name.split(' | ').map((item) => '‘' + item + '’');
        const any = names.join(' 또는 ');
        const words: Record<Need['kind'], string> = {
            role: any + ' 역할',
            permission: any + ' 권한',
            session: '로그인',
            flag: any + ' 기능 플래그',
            setting: value === null ? any + ' 설정' : any + '에서 ‘' + value + '’ 선택',
            control: any + ' 사용',
            data: '데이터 (' + name + ')',
            unknown: '코드에서 해석하지 못한 조건 (' + name + ')',
        };
        return words[kind] + (negated ? ' 없이' : '');
    }
    /** Explains attempts whose effect is unknown. Others need no explanation. */
    doubt(status: Attempt['status']): string {
        switch (status) {
            case 'Reserved': {
                return '전송을 시작한 기록이 없습니다. 실행한 행동으로 세지 않습니다.';
            }
            case 'Dispatching': {
                return '브라우저에 전달하던 중 기록이 끝났습니다. 서비스에 반영됐는지 알 수 없습니다.';
            }
            case 'Unknown': {
                return '전달한 뒤 결과를 확인하지 못했습니다.';
            }
            case 'Observed':
            case 'Rejected':
            case 'Failed': {
                return '';
            }
        }
    }
    brief(value: string): string {
        const [head = ''] = /^.{0,60}/su.exec(value) ?? [];
        return head === value ? value : head + '… (' + String(value.length) + '자)';
    }
    input({ partition, value }: InputChoice): string {
        const name = this.partitions[partition];
        return value === '' ? name : name + ' “' + this.brief(value) + '”';
    }
    factor({ name, kind, value }: Factor): string {
        switch (kind) {
            case 'filled': {
                return '‘' + name + '’ 입력';
            }
            case 'checked': {
                return '‘' + name + '’ 켜기';
            }
            case 'selected': {
                return (
                    '‘' +
                    name +
                    '’에서 ' +
                    (value === null ? '아무거나' : '‘' + value + '’') +
                    ' 선택'
                );
            }
        }
    }
    /** Which combination a trial looked at. */
    trial({ without, instead }: Trial, factors: readonly Factor[]): string {
        if (without === null) return '모두 맞춤';
        const name = '‘' + (factors.find((f) => f.actionId === without)?.name ?? without) + '’';
        return instead === undefined
            ? name + '만 빼고 맞춤'
            : name + '에서 대신 ‘' + instead + '’ 선택';
    }
    typeface({ value, uses }: DesignProfile['typography'][number]): string {
        const { role, family, size, weight, lineHeight, color } = value;
        const height = lineHeight === null ? '' : ' / ' + String(lineHeight) + 'px';
        const parts = [
            family + ' ' + String(size) + 'px' + height,
            '굵기 ' + String(weight),
            color,
        ];
        return [this.textRoles[role], ...parts, String(uses) + '회'].join(' · ');
    }
    time(at: number): string {
        return new Date(at).toLocaleString('ko-KR');
    }
    duration(ms: number): string {
        const seconds = Math.round(ms / 1000);
        if (seconds < 60) return String(Math.round(ms / 100) / 10) + '초';
        const minutes = Math.floor(seconds / 60);
        const [whole, rest, units] =
            minutes < 60
                ? [minutes, seconds % 60, ['분', '초'] as const]
                : [Math.floor(minutes / 60), minutes % 60, ['시간', '분'] as const];
        const tail = rest === 0 ? '' : ' ' + String(rest) + units[1];
        return String(whole) + units[0] + tail;
    }
}
