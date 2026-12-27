import type { InterventionRecord, RunSummary } from '@ade/contracts';

const errors = new Map(
    Object.entries({
        'Map QA incomplete': 'ade qa check의 차단 항목을 먼저 해결하세요.',
        'Map empty':
            '준비된 명세가 없어 지도를 만들지 않았습니다. docs/specs의 ready 명세를 확인하세요.',
        'Map conflict': '기존 docs/code-map.html을 보존했습니다. 경로를 확인하세요.',
        'Map changed': '지도 생성 중 입력이 변경되었습니다. 다시 확인하세요.',
        'Map input too large': '명세 제목 목록이 AI 입력 한도를 넘었습니다.',
        'Local or private target':
            '내부 주소 접근을 차단했습니다. 승인된 루프백 테스트에는 --allow-local을 사용하세요.',
        'Sensitive URL': '인증·개인정보가 포함되지 않은 시작 주소가 필요합니다.',
        'Invalid or restricted start URL': '조회용 HTTP(S) 주소를 입력하세요.',
        'Expected sandbox': '--isolated는 승인된 sandbox에서만 사용할 수 있습니다.',
        'Restricted capability': '요청한 실행 권한은 이 환경에서 사용할 수 없습니다.',
        'Service origin mismatch': '등록된 서비스의 출처와 일치하지 않습니다.',
        'Login role must differ': '--login-role에는 --role과 다른 이름을 사용하세요.',
        'No earlier run': '같은 주소, 환경, 역할로 끝난 이전 실행이 없습니다.',
        'Runs must differ': '서로 다른 두 실행을 지정하세요.',
        'Baseline does not match': '주소, 환경, 역할이 같은 실행만 기준으로 쓸 수 있습니다.',
        'Baseline is not finished': '끝난 실행만 기준으로 쓸 수 있습니다.',
        'Source folder not found': '--source에 지정한 폴더를 찾을 수 없습니다.',
        'Source folder is too broad':
            '--source에는 디스크 전체가 아니라 프로젝트 폴더를 지정하세요.',
        'Source folder missing': '--source-build는 --source와 함께 사용하세요.',
        'Web page is not built': '관리 화면 파일이 없습니다. 먼저 pnpm build를 실행하세요.',
        'Invalid port': '포트는 0에서 65535 사이의 정수여야 합니다.',
        'Invalid format': 'html 또는 json 형식을 사용하세요.',
        'Invalid decision':
            '--recheck, --login, --approve, --defer, --cancel 중 하나만 지정하세요.',
        'Run not found': '실행 기록을 찾을 수 없습니다. --data-dir과 두 ID를 확인하세요.',
        'Request not found': '요청을 찾을 수 없습니다. ade requests <run-id>로 확인하세요.',
        'Request is closed': '이미 끝난 요청입니다.',
        'Run is finished': '이미 끝난 실행입니다. 새로 탐색하려면 ade explore를 사용하세요.',
        'Run is already active': '다른 프로세스가 이 실행을 진행하고 있습니다.',
        'Run cannot be resumed': '재개 정보가 저장되기 전 버전의 실행이라 이어서 할 수 없습니다.',
        'Run ownership lost': '다른 프로세스가 이 실행을 넘겨받아 중단했습니다.',
        'Run did not answer':
            '실행 중인 프로세스가 제한 시간 안에 응답하지 않았습니다. 요청은 전달되어 있습니다.',
        'QA documents have problems':
            '명세나 QA 기록에 읽을 수 없는 부분이 있습니다. ade qa check로 위치를 확인하세요.',
        'No QA documents':
            'docs/specs에 기능 명세가 없습니다. --project로 프로젝트 폴더를 지정하세요.',
        'Unknown QA subject': '--only에 지정한 ID를 명세와 버그 보고서에서 찾을 수 없습니다.',
        'Project folder not found': '--project에 지정한 폴더를 찾을 수 없습니다.',
        'browser-unavailable':
            '브라우저를 시작할 수 없습니다. pnpm exec playwright install chromium을 실행했는지 확인하세요.',
        'QA needs an isolated target':
            'QA는 데이터를 실제로 바꿉니다. 이 컴퓨터가 아닌 주소는 격리된 시험 환경일 때만 --isolated와 함께 사용하세요.',
        CLAUDE_TOKEN_REQUIRED:
            'Claude 토큰이 없습니다. claude setup-token으로 발급해 .env.local에 CLAUDE_CODE_OAUTH_TOKEN=<토큰>으로 적거나 환경 변수로 설정하세요. 새로 시작할 때는 --provider codex로 Codex를 쓸 수 있고, ade explore는 --no-ai로 AI 없이 실행할 수 있습니다.',
        CLAUDE_TOKEN_EXPOSED:
            'Claude 토큰을 적은 파일이 Git에서 제외됐는지 확인할 수 없어 시작하지 않았습니다. .env.local과 .env를 .gitignore에 넣으세요. 이미 커밋한 파일이면 git rm --cached로 빼고 토큰을 새로 발급하세요.',
        CODEX_LOGIN_REQUIRED:
            'Codex 로그인이 없거나 한 시간 안에 만료됩니다. codex login을 실행한 뒤 다시 시도하세요. 로그인했는데도 이 안내가 나오면 Codex 설정에서 cli_auth_credentials_store를 "file"로 바꾸고 다시 로그인하세요.',
        MODEL_REQUIRED:
            '프로그램이 직접 넣은 모델로 시작한 실행입니다. 같은 모델을 넣은 프로그램에서 이어서 하세요.',
        'Incompatible run format': '이 버전과 기록 형식이 달라 재개할 수 없습니다.',
        'Incomplete ledger': '저장된 기록이 일부 없어 안전하게 재개할 수 없습니다.',
    })
);
/** Only mapped messages are shown. Validation failures can contain raw user input. */
export function explain(error: unknown): string {
    const message = error instanceof Error ? error.message : '';
    if (message.startsWith('Recovered state differs'))
        return '저장된 상태와 복구한 상태가 달라 재개를 중단했습니다. 기록은 그대로 있습니다.';
    return errors.get(message) ?? '실행할 수 없습니다. URL, 정책, 실행 ID, 저장 경로를 확인하세요.';
}
function describe(item: InterventionRecord) {
    const { id, kind, status, reason, guide, affected, createdAt, updatedAt } = item;
    return {
        requestId: id,
        kind,
        status,
        reason,
        guide,
        affected: affected.length,
        createdAt: new Date(createdAt).toISOString(),
        updatedAt: new Date(updatedAt).toISOString(),
    };
}
/** The user or, in a run without limits, the service itself wanted a break. */
export function afterPause(runId: string): readonly string[] {
    return [
        '저장한 지점부터 이어서 탐색할 수 있습니다. 서비스가 요청을 제한해 멈췄다면 5분 이상 지난 뒤 실행하세요.',
        `  ade resume ${runId}`,
    ];
}
/** How to go on with a run that stopped for its user. */
export function nextSteps({ runId, status, requests }: RunSummary): readonly string[] {
    const open = requests.filter((item) => !closed.has(item.status));
    const login = open.find(({ kind }) => kind === 'LoginRequired' || kind === 'MfaRequired');
    const others = open.length - (login ? 1 : 0);
    const more = others > 0 || (login !== undefined && status !== 'Waiting');
    return [
        ...(login && status === 'Waiting'
            ? [
                  '로그인하면 볼 수 있는 기능이 남아 있습니다. 전용 창을 열어 직접 로그인한 뒤 이어서 탐색하세요.',
                  `  ade resolve ${login.id} --login`,
                  `  ade resume ${runId}`,
                  '로그인 없이 계속하려면 --login 대신 --defer를 사용하세요.',
              ]
            : []),
        ...(more ? [`사용자 확인이 필요한 항목이 있습니다. ade requests ${runId}`] : []),
    ];
}
const closed: ReadonlySet<InterventionRecord['status']> = new Set([
    'Resolved',
    'Cancelled',
    'Deferred',
]);
/** What another terminal needs to decide the next step. */
export function describeRun({ requests, ...run }: RunSummary): Readonly<Record<string, unknown>> {
    return { ...run, requests: requests.map((item) => describe(item)) };
}
