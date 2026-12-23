import type { QaStepResult } from '@ade/ports';

type Reason = Extract<QaStepResult, { status: 'failed' }>['reason'] | 'write-blocked';
const reasons: Readonly<Record<Reason, string>> = {
    'target-missing': '조작할 대상이 화면에 없습니다.',
    'target-ambiguous': '이름이 같은 대상이 여러 개라 고를 수 없습니다.',
    'target-disabled': '조작할 대상이 비활성 상태입니다.',
    'target-covered': '다른 요소가 조작할 대상을 가리고 있습니다.',
    'option-missing': '고를 선택지가 없습니다.',
    'account-missing': '시험용 계정이 없습니다. ADE_LOGIN_ID와 ADE_LOGIN_SECRET을 설정하세요.',
    'left-service': '조작한 뒤 다른 서비스로 이동했습니다.',
    'page-unavailable': '화면을 열 수 없거나 화면이 응답하지 않습니다.',
    failed: '조작을 마치지 못했습니다.',
    'write-blocked': '외부 서비스로 보내는 변경을 막아서 판단할 수 없습니다.',
};
function known(reason: string): reason is Reason {
    return Object.hasOwn(reasons, reason);
}
export function reasonOf(reason: string): string {
    return known(reason) ? reasons[reason] : reasons.failed;
}
