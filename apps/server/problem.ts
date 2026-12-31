import { randomUUID } from 'node:crypto';
import type { ProblemReport } from '@ade/contracts';
import { ZodError } from 'zod';

/** A refusal that the caller may read. Any other error is reported without its text. */
export class Problem extends Error {
    readonly correlationId = randomUUID();
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly retryable = false
    ) {
        super(message);
    }
    report(): ProblemReport {
        const { code, message, retryable, correlationId } = this;
        return { code, message, retryable, correlationId };
    }
}
type Known = readonly [status: number, code: string, message: string, retryable?: boolean];
const known = new Map<string, Known>(
    Object.entries({
        'Run not found': [404, 'run-not-found', '실행 기록을 찾을 수 없습니다.'],
        'Request not found': [404, 'request-not-found', '요청을 찾을 수 없습니다.'],
        'No earlier run': [404, 'no-earlier-run', '비교할 이전 실행이 없습니다.'],
        'Runs must differ': [400, 'same-run', '서로 다른 두 실행을 고르세요.'],
        'Request is closed': [409, 'request-closed', '이미 끝난 요청입니다.'],
        'Run is finished': [409, 'run-finished', '이미 끝난 실행입니다.'],
        'Run is already active': [409, 'run-active', '다른 프로세스가 진행 중입니다.', true],
        'Run cannot be resumed': [409, 'run-unsupported', '이어서 할 수 없는 이전 형식입니다.'],
        'Run ownership lost': [409, 'run-taken', '다른 프로세스가 이 실행을 넘겨받았습니다.'],
        'Run did not answer': [
            504,
            'no-answer',
            '실행 중인 프로세스가 제한 시간 안에 응답하지 않았습니다. 요청은 전달되어 있습니다.',
            true,
        ],
        'Incompatible run format': [409, 'run-format', '기록 형식이 달라 재개할 수 없습니다.'],
        'Incomplete ledger': [409, 'run-incomplete', '저장된 기록이 일부 없어 재개할 수 없습니다.'],
        'Baseline does not match': [
            409,
            'baseline-mismatch',
            '주소, 환경, 역할이 같은 실행만 기준으로 쓸 수 있습니다.',
        ],
        'Baseline is not finished': [409, 'baseline-open', '끝난 실행만 기준으로 쓸 수 있습니다.'],
        'Local or private target': [
            400,
            'private-target',
            '내부 주소는 ‘내 컴퓨터의 서비스’를 켠 경우에만 탐색합니다.',
        ],
        'Sensitive URL': [400, 'sensitive-url', '인증 정보나 개인정보가 없는 주소가 필요합니다.'],
        'Invalid or restricted start URL': [
            400,
            'invalid-url',
            '조회용 HTTP(S) 주소를 입력하세요.',
        ],
        'Expected sandbox': [400, 'expected-sandbox', '격리 확인은 샌드박스에서만 쓸 수 있습니다.'],
        'Restricted capability': [
            400,
            'restricted',
            '격리된 샌드박스가 아니면 변경 권한을 줄 수 없습니다.',
        ],
        'Service origin mismatch': [409, 'origin-mismatch', '등록된 서비스의 주소와 다릅니다.'],
        MODEL_SANDBOX_UNAVAILABLE: [
            409,
            'model-sandbox-unavailable',
            'Linux에서 AI 실행 환경을 격리할 수 없습니다. /usr/bin/bwrap 설치와 사용자 네임스페이스 허용 여부를 확인하세요.',
        ],
        CLAUDE_TOKEN_REQUIRED: [
            409,
            'claude-token',
            'Claude 토큰이 없습니다. claude setup-token으로 발급해 .env.local에 CLAUDE_CODE_OAUTH_TOKEN으로 적은 뒤 다시 시도하세요.',
        ],
        CLAUDE_TOKEN_EXPOSED: [
            409,
            'claude-token-exposed',
            'Claude 토큰을 적은 파일이 Git에서 제외됐는지 확인할 수 없습니다. .gitignore에 넣고, 이미 커밋한 파일이면 git rm --cached로 뺀 뒤 다시 시도하세요.',
        ],
        CODEX_LOGIN_REQUIRED: [
            409,
            'codex-login',
            'Codex 로그인이 없거나 한 시간 안에 만료됩니다. codex login을 실행한 뒤 다시 시도하세요.',
        ],
        MODEL_REQUIRED: [
            409,
            'model-required',
            '프로그램이 직접 넣은 모델로 시작한 실행입니다. 같은 모델을 넣은 프로그램에서 이어서 하세요.',
        ],
        'Login role must differ': [400, 'login-role', '로그인 역할은 기본 역할과 달라야 합니다.'],
    } satisfies Record<string, Known>)
);
/** Raw messages can contain addresses or input, so only expected ones are passed on. */
export function problemOf(error: unknown): Problem {
    if (error instanceof Problem) return error;
    if (error instanceof ZodError || error instanceof SyntaxError)
        return new Problem(400, 'invalid-request', '요청 형식이 올바르지 않습니다.');
    const found = known.get(error instanceof Error ? error.message : '');
    if (found) return new Problem(...found);
    return new Problem(500, 'internal', '처리하지 못했습니다. 서버 로그를 확인하세요.');
}
