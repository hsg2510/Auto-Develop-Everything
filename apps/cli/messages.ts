import { launcherTrouble } from '@ade/bootstrap';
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
            '브라우저를 시작할 수 없습니다. ade project browser로 Chromium을 설치했는지 확인하세요. Linux 시스템 라이브러리는 project browser --with-deps로 설치합니다.',
        'QA needs an isolated target':
            'QA는 데이터를 실제로 바꿉니다. 이 컴퓨터가 아닌 주소는 격리된 시험 환경일 때만 --isolated와 함께 사용하세요.',
        'No screens to check':
            'route가 있는 ready 명세가 없습니다. docs/specs의 명세에 화면 주소를 적고 ready로 바꾸세요.',
        'QA agent missing':
            '등록된 전용 검사가 없습니다. .ade/qa에 검사가 있으면 ade project qa <주소>를, 없으면 ade qa setup을 실행하세요. 다른 위치에 만들었다면 --agent-home과 --agent-name을 확인하세요.',
        'QA agent files changed':
            '등록한 전용 검사의 파일이 바뀌어 실행하지 않았습니다. draft를 확인하고 ade qa validate로 다시 등록하세요.',
        'Agent folder inside project':
            '전용 폴더는 프로젝트 밖에 있어야 합니다. --agent-home이나 ADE_QA_HOME을 프로젝트 밖으로 지정하세요.',
        'Agent folder linked elsewhere':
            '전용 폴더나 그 안의 파일이 심볼릭 링크라서 중단했습니다. 링크를 지우거나 다른 --agent-home을 지정하세요.',
        'Agent writing stopped':
            '검사 작성을 끝내지 못하고 멈췄습니다. 쓰던 검사는 그대로입니다. 시간이 부족했다면 --max-duration-ms를 늘려 다시 실행하세요.',
        'Agent draft missing': '작성할 자리가 없습니다. 먼저 ade qa setup을 실행하세요.',
        'Agent draft invalid':
            'draft에는 agent.json과 checks, lib 폴더의 .mjs 파일만 둘 수 있습니다. 파일 이름은 영어 소문자, 숫자, 하이픈으로 적으세요.',
        'Agent manifest invalid':
            'draft나 .ade/qa의 agent.json을 읽을 수 없습니다. version, excluded, defects의 형식을 확인하세요.',
        'Agent address missing': '--ai는 검사를 바로 입증하므로 폐기용 앱의 주소가 필요합니다.',
        'Agent runs without AI':
            '--agent는 등록된 검사를 AI 없이 실행합니다. --ai를 빼거나, 검사를 다시 쓰려면 ade qa sync <주소> --ai를 사용하세요.',
        'Agent option missing': '--agent-home과 --agent-name은 --agent와 함께 사용하세요.',
        'Browser QA missing':
            '.ade/browser-qa/index.mjs가 없습니다. ade-develop 스킬의 references/browser-qa.md를 보고 작성하거나 --project를 확인하세요.',
        'Browser QA linked elsewhere':
            '.ade/browser-qa나 그 안의 파일이 심볼릭 링크라서 실행하지 않았습니다.',
        'Browser QA too large':
            '.ade/browser-qa에는 1MB 이하의 .mjs 파일을 200개까지 둘 수 있습니다.',
        'sandbox-unavailable':
            '생성된 검사를 격리할 수 없어 실행하지 않았습니다. Linux에서는 /usr/bin/bwrap과 사용자 네임스페이스를, macOS에서는 sandbox-exec를 확인하세요.',
        'ADE archive missing':
            '고정할 버전이 필요합니다. --registry-version <버전>으로 사내 registry의 버전을, --archive <auto-develop-everything-버전.tgz>로 배포 파일을 지정하세요.',
        'ADE source ambiguous': '--archive와 --registry-version 중 하나만 지정하세요.',
        'ADE registry version inexact':
            '--registry-version에는 0.8.0처럼 정확한 버전을 적으세요. latest나 범위는 쓸 수 없습니다.',
        'ADE registry version unsupported':
            '이 버전의 실행기는 사내 registry를 쓸 수 없습니다. 0.8.0 이상을 지정하거나 --archive로 배포 파일을 지정하세요.',
        'ADE registry version not found':
            '사내 registry에 이 버전이 없습니다. 게시한 버전을 확인하세요.',
        'ADE registry answer invalid': '사내 registry의 응답을 읽을 수 없습니다.',
        'ADE registry archive differs':
            '사내 registry에서 받은 파일이 게시 정보와 달라 사용하지 않았습니다. 다시 실행해도 같으면 게시한 사람에게 알리세요.',
        'ADE archive not found': '--archive에 지정한 파일을 찾을 수 없습니다.',
        'ADE archive invalid': 'ADE의 배포 파일이 아니거나 손상된 파일입니다.',
        'ADE archive unsupported':
            '이 배포 파일의 의존성을 고정할 수 없습니다. 그 버전 이상의 ADE로 다시 실행하세요.',
        'Project already pinned':
            '이 프로젝트는 다른 배포 파일로 고정돼 있습니다. 바꾸려면 ade project update에 --registry-version <버전>이나 --archive <tgz>를 붙여 실행하세요.',
        'Project not set up':
            '.ade/config.json이 없습니다. 먼저 ade project init에 --registry-version <버전>이나 --archive <tgz>를 붙여 실행하세요.',
        'Project settings invalid':
            '.ade/config.json을 읽을 수 없습니다. ade.version, ade.sha256과 app의 형식을 확인하세요.',
        'Project ignore rules unclear':
            '필요한 파일을 허용하면 보이던 파일이 숨겨지거나 다른 파일이 Git에 드러나 .ade/.gitignore를 되돌렸습니다. 규칙을 확인하고 필요한 파일의 예외를 직접 더한 뒤 다시 실행하세요.',
        'Project launcher changed':
            '.ade/ade.mjs가 ADE가 쓴 내용과 달라 바꾸지 않았습니다. 바꾸려면 --replace를 붙이세요. 고친 파일은 backups에 남깁니다.',
        'Project data is newer':
            '이 프로젝트의 자료를 더 새로운 ADE가 만들었습니다. 아무것도 바꾸지 않았습니다. 그 버전으로 실행하세요.',
        'Project app not set':
            '앱의 주소가 필요합니다. ade project qa <주소>로 실행하거나 .ade/config.json의 app.command에 기동 명령을 적으세요.',
        'Project app missing': 'app.command의 프로그램을 시작할 수 없습니다. 이름을 확인하세요.',
        'Project app timeout':
            'app.command가 제한 시간 안에 주소를 알려 주지 않아 끝냈습니다. 준비되면 {"url":"…"} 한 줄을 출력하는지 확인하세요.',
        'Project app cancelled': '앱이 준비되기 전에 중단했습니다.',
        'Agent folder empty': '--from에 지정한 폴더에 agent.json과 검사가 없습니다.',
        'QA originals exist':
            '.ade/qa에 이미 검사나 제외 이유가 있어 가져오지 않았습니다. 기존 검사를 확인하세요.',
        'QA originals missing':
            '.ade/qa에 Git이 추적할 검사가 없습니다. ade qa setup으로 작성하고 등록한 뒤 ade project save로 저장하세요.',
        'QA originals invalid':
            '.ade/qa에는 agent.json과 checks, lib 폴더의 .mjs 파일만 둘 수 있습니다. 파일 이름은 영어 소문자, 숫자, 하이픈으로 적으세요.',
        'QA originals changed':
            '작업을 시작한 뒤 .ade/qa의 원본이 바뀌어 저장하지 않았습니다. 두 내용을 합쳐 다시 등록하거나 --replace를 붙이세요. 바꾸기 전 원본은 backups에 남깁니다.',
        'QA registration outdated':
            '등록본이 .ade/qa의 원본보다 오래돼 저장하지 않았습니다. ade project qa <주소>로 원본을 등록하세요. 이전 검사로 되돌리려면 --replace를 붙이세요. 바꾸기 전 원본은 backups에 남깁니다.',
        'QA original hidden':
            '같은 이름의 파일이 .ade/qa에 있지만 Git에서 제외돼 있어 덮어쓰지 않았습니다. 그 파일을 확인하세요.',
        'QA registration not saved':
            '등록한 검사가 .ade/qa에 저장되지 않아 실행하지 않았습니다. ade project save로 저장하거나, 원본으로 되돌리려면 ade project restore --discard-draft 후 ade qa validate <주소>를 실행하세요.',
        'Browser installation failed':
            'Chromium 설치에 실패했습니다. 네트워크와 설치 로그를 확인하세요.',
        'Login display missing':
            '로그인 창에 사용할 DISPLAY가 없습니다. X11 화면을 연결한 터미널에서 같은 명령을 다시 실행하거나 --defer로 보류하세요.',
        'Linux dependencies only':
            '--with-deps는 Linux에서만 지원합니다. 다른 운영체제에서는 project browser를 실행하세요.',
        MODEL_INPUT_TOO_LARGE:
            '명세가 AI 입력 한도를 넘었습니다. 명세를 나누거나 코딩 에이전트로 직접 작성하세요.',
        MODEL_SANDBOX_UNAVAILABLE:
            'Linux에서 AI 실행 환경을 격리할 수 없습니다. /usr/bin/bwrap 설치와 사용자 네임스페이스 허용 여부를 확인하세요.',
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
function providerTrouble(message: string): string | undefined {
    const [, provider, trouble] =
        /^(CLAUDE|CODEX)_(UNAVAILABLE|TIMEOUT|CANCELLED|MALFORMED_RESPONSE)$/u.exec(message) ?? [];
    if (provider === undefined) return undefined;
    const name = provider === 'CLAUDE' ? 'Claude' : 'Codex';
    if (trouble === 'TIMEOUT')
        return `${name}가 제한 시간 안에 답하지 않았습니다. 다시 실행하세요.`;
    if (trouble === 'CANCELLED') return `${name} 호출을 중단했습니다.`;
    return `${name}의 답을 받지 못했습니다. 설치와 로그인, 네트워크를 확인하세요.`;
}
export function explain(error: unknown): string {
    const message = error instanceof Error ? error.message : '';
    const [, code] = /^Project app ended: (\w+)$/u.exec(message) ?? [];
    if (code !== undefined)
        return `app.command가 주소를 알려 주기 전에 끝났습니다. 종료 코드 ${code}`;
    if (message.startsWith('Recovered state differs'))
        return '저장된 상태와 복구한 상태가 달라 재개를 중단했습니다. 기록은 그대로 있습니다.';
    const [, flaw] = /^Browser QA invalid: ([^]+)$/u.exec(message) ?? [];
    if (flaw !== undefined) return `.ade/browser-qa/index.mjs를 사용할 수 없습니다. ${flaw}`;
    return (
        errors.get(message) ??
        launcherTrouble(error) ??
        providerTrouble(message) ??
        '실행할 수 없습니다. URL, 정책, 실행 ID, 저장 경로를 확인하세요.'
    );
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
