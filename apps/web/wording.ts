import type {
    ChangeItem,
    ChangeReason,
    ChangeStatus,
    ChangedAspect,
    Decision,
    InterventionKind,
    Limitation,
    RunCard,
    Scope,
    ShownStatus,
} from '@ade/contracts';
import { ReportLabels } from '@ade/reporting';

/** Wording that the page shares with the written reports. */
export const labels = new ReportLabels();
export type Tone = 'good' | 'busy' | 'wait' | 'bad' | 'plain';
interface Worded {
    readonly text: string;
    readonly tone: Tone;
}

const statuses: Readonly<Record<ShownStatus, Worded>> = {
    Running: { text: '탐색 중', tone: 'busy' },
    Paused: { text: '일시정지', tone: 'plain' },
    Waiting: { text: '사용자 대기', tone: 'wait' },
    Finished: { text: '완료', tone: 'good' },
    Interrupted: { text: '중단됨 · 재개 가능', tone: 'wait' },
    Unsupported: { text: '이전 형식', tone: 'plain' },
};
/** Answering a request does not continue the run by itself. A person decides when it goes on. */
export function isAnswered({ status, active, openRequests }: RunCard): boolean {
    return status === 'Waiting' && !active && openRequests === 0;
}
/** A finished run says how it ended, because only one of the ways means that all was seen. */
export function wordStatus(run: RunCard): Worded {
    const { status, stopReason } = run;
    if (isAnswered(run)) return { text: '이어서 탐색 가능', tone: 'wait' };
    if (status !== 'Finished' || stopReason === null) return statuses[status];
    const tone = stopReason === 'Failed' ? 'bad' : 'good';
    return { text: '종료 · ' + labels.stops[stopReason], tone };
}
export const environments: Readonly<Record<Scope['environment'], string>> = {
    unknown: '확인되지 않은 환경',
    sandbox: '샌드박스',
    staging: '스테이징',
    production: '운영',
};
export const changes: Readonly<Record<ChangeStatus, Worded & { readonly hint: string }>> = {
    Added: {
        text: '새로 확인',
        tone: 'good',
        hint: '이번에 처음 봤습니다. 이전에 없었다는 뜻은 아닙니다.',
    },
    Modified: { text: '달라짐', tone: 'wait', hint: '이름, 입력, 조건 또는 결과가 바뀌었습니다.' },
    NotObserved: {
        text: '이번에 못 봄',
        tone: 'bad',
        hint: '이것만으로 삭제됐다고 판단하지 않습니다.',
    },
    Reappeared: { text: '다시 나타남', tone: 'busy', hint: '더 이전 실행에서 본 기능입니다.' },
    Unconfirmed: {
        text: '판단 보류',
        tone: 'plain',
        hint: '두 실행에 모두 있지만 동작을 비교할 수 없습니다.',
    },
    Unchanged: { text: '그대로', tone: 'plain', hint: '같은 조건에서 같은 결과를 봤습니다.' },
};
/** A new or returning feature is missing in the earlier run. Any other one in the later run. */
export function wordReasons({ status, reasons }: ChangeItem): string {
    const lacking = status === 'Added' || status === 'Reappeared' ? '이전' : '이번';
    const words: Readonly<Record<ChangeReason, string>> = {
        'page-new': '이번에 처음 들어간 화면에 있음',
        'page-visited': '두 실행 모두 이 화면을 봄',
        'page-not-visited': '이번에는 이 화면에 들어가지 않음',
        'role-not-explored': lacking + ' 실행은 이 역할로 탐색하지 않음',
        'stopped-early': lacking + ' 실행이 모두 보기 전에 끝남',
        'left-for-later': '이전에 확인한 기능이라 이번에는 건너뜀',
        'behavior-not-observed': '한쪽 실행에서 동작 결과를 보지 못함',
    };
    return reasons.map((reason) => words[reason]).join(' · ');
}
export const limitations: Readonly<Record<Limitation, string>> = {
    'roles-differ': '두 실행이 탐색한 역할이 다릅니다.',
    'permissions-differ': '두 실행에 허용한 변경 권한이 다릅니다.',
    'base-stopped-early': '이전 실행이 모두 보기 전에 끝났습니다.',
    'head-stopped-early': '이번 실행이 모두 보기 전에 끝났습니다.',
    'head-incremental': '이번 실행은 이전에 확인한 기능을 일부만 다시 실행했습니다.',
};
export const blockers = { origin: '주소', environment: '환경', role: '기본 역할' } as const;
export const aspects: Readonly<Record<ChangedAspect['kind'], string>> = {
    name: '이름',
    inputs: '입력 항목',
    constraints: '입력 조건',
    outcome: '실행 결과',
};
/** What a person can answer. The condition is checked in the browser in every case. */
export function answersFor(kind: InterventionKind, permission: boolean): readonly Decision[] {
    if (permission) return ['approve', 'cancel'];
    const login = kind === 'LoginRequired' || kind === 'MfaRequired';
    return [...(login ? (['login'] as const) : []), 'recheck', 'defer', 'cancel'];
}
export const answers: Readonly<Record<Decision, string>> = {
    login: '로그인 창 열기',
    recheck: '다시 확인',
    approve: '실행 승인',
    defer: '나중에',
    cancel: '요청 거절',
};
export function count(value: number): string {
    return value.toLocaleString('ko-KR');
}
