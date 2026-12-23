import { randomUUID } from 'node:crypto';
import type {
    Affected,
    Condition,
    InterventionKind,
    InterventionRecord,
    LedgerChange,
} from '@ade/contracts';
import type { RunJournal } from './journal.js';
import { taskKey } from './scheduler.js';

const reasons: Readonly<Record<InterventionKind, string>> = {
    LoginRequired: 'login-required',
    MfaRequired: 'mfa-required',
    PermissionRequired: 'forbidden',
    DataRequired: 'awaiting-data',
    ApprovalRequired: 'awaiting-request',
    WriteConfirmation: 'awaiting-request',
    PaymentConfirmation: 'awaiting-request',
    UncertainWrite: 'write-frozen',
};
const guides: Readonly<Record<InterventionKind, string>> = {
    LoginRequired:
        '전용 브라우저 창에서 직접 로그인하세요. 비밀번호와 인증번호는 저장하거나 기록하지 않습니다.',
    MfaRequired: '전용 브라우저 창에서 추가 인증을 직접 완료하세요.',
    PermissionRequired: '이 화면을 볼 권한이 있는 계정이 필요합니다. 권한을 받은 뒤 재확인하세요.',
    DataRequired: '이 기능에 필요한 데이터를 서비스에서 준비한 뒤 재확인하세요.',
    ApprovalRequired: '담당자의 승인을 받은 뒤 재확인하세요.',
    WriteConfirmation: '격리된 테스트 서비스가 맞으면 이 효과의 실행을 승인하세요.',
    PaymentConfirmation:
        '이 동작은 실제 결제로 이어질 수 있습니다. 실행해도 되면 승인하고, 아니면 취소하세요.',
    UncertainWrite:
        '이 변경이 서비스에 반영됐는지 확인하세요. 재확인으로 찾지 못하면 자동으로 다시 실행하지 않습니다.',
};
function recheckOf(condition: Condition): string {
    switch (condition.type) {
        case 'session': {
            return '저장된 세션으로 보호된 화면을 다시 열어 로그인 상태를 확인합니다.';
        }
        case 'access': {
            return '같은 경로를 다시 열어 접근 제한이 사라졌는지 확인합니다.';
        }
        case 'control': {
            return '같은 화면에서 해당 컨트롤이 활성화됐는지 확인합니다.';
        }
        case 'marker': {
            return condition.marker === null
                ? '표식이 없는 변경이라 자동으로 확인할 수 없습니다. 직접 확인한 뒤 요청을 닫으세요.'
                : `알려진 조회 화면에서 표식 ${condition.marker}이 정확히 한 건인지 확인합니다.`;
        }
        case 'payment': {
            return '사용자가 승인하면 같은 화면에서 이 동작을 한 번 실행합니다.';
        }
        case 'permission': {
            return '격리된 sandbox 실행인지 확인하고 실행 정책에 효과를 추가합니다.';
        }
    }
}
function covers(known: InterventionRecord, affected: readonly Affected[]): boolean {
    const keys = new Set(known.affected.map((a) => taskKey(a.stateId, a.actionId)));
    return affected.every((a) => keys.has(taskKey(a.stateId, a.actionId)));
}
export interface Question {
    readonly kind: InterventionKind;
    readonly reason: string;
    readonly condition: Condition;
    readonly affected: readonly Affected[];
}

/** Turns blocked work into one durable request per missing condition. */
export class RequestDesk {
    constructor(private readonly journal: RunJournal) {}
    #key({ kind, condition }: Question): string {
        const { scope } = this.journal.record.plan;
        const target =
            condition.type === 'session'
                ? [condition.role, condition.account]
                : condition.type === 'marker'
                  ? [condition.attemptId]
                  : condition.type === 'permission'
                    ? [condition.effect]
                    : [condition.location.role, this.#place(condition), condition.actionId];
        return [scope.serviceId, scope.environment, kind, ...target].join('/').slice(0, 4096);
    }
    // Screens of one template share a wall. Asking once per record would repeat the question.
    #place(condition: Extract<Condition, { type: 'access' | 'control' | 'payment' }>): string {
        const { stateId } = condition.location;
        const state = stateId === null ? undefined : this.journal.record.states.get(stateId);
        return state?.template ?? 'unknown';
    }
    /** Changes to commit. Empty when the user has already declined the same condition. */
    raise(question: Question): readonly LedgerChange[] {
        const { record, ref, now } = this.journal;
        const { kind, reason, condition, affected } = question;
        const queue = record.autonomy.interventions;
        const key = this.#key(question);
        const known = queue.snapshot().find((item) => item.key === key);
        if (known?.status === 'Cancelled') return [];
        if (known && known.status !== 'Resolved' && covers(known, affected)) return [];
        const raised = queue.raise(
            {
                ...ref,
                id: 'req-' + randomUUID(),
                key,
                kind,
                reason,
                condition,
                affected: [...affected],
                guide: guides[kind],
                recheck: recheckOf(condition),
            },
            now
        );
        const asked = { type: 'intervention', record: raised.record } as const;
        const entries = affected.map((entry) => ({ ...entry, reason: reasons[kind] }));
        return entries.length === 0 ? [asked] : [asked, { type: 'held', entries }];
    }
    open(): readonly InterventionRecord[] {
        return this.journal.record.autonomy.interventions.open();
    }
    /** The user's claim. It starts a check and never satisfies the condition by itself. */
    async submit(id: string, note: string): Promise<InterventionRecord> {
        const item = this.journal.record.autonomy.interventions.get(id);
        const { now } = this.journal;
        if (item.snapshot().status === 'Rechecking') item.reject(now, 'interrupted');
        if (item.snapshot().status !== 'Submitted') item.submit(now, note);
        item.recheck(now);
        await this.#save(item.snapshot());
        return item.snapshot();
    }
    /** The agent noticed by itself that the condition may hold now. */
    async recheck(id: string): Promise<void> {
        const item = this.journal.record.autonomy.interventions.get(id);
        item.recheck(this.journal.now);
        await this.#save(item.snapshot());
    }
    async resolve(id: string, basis: string, more: readonly LedgerChange[] = []): Promise<void> {
        const item = this.journal.record.autonomy.interventions.get(id);
        item.resolve(this.journal.now, basis);
        await this.#save(item.snapshot(), more);
    }
    /** The condition was seen to hold before anyone answered. One commit leaves no open check. */
    async withdraw(id: string, basis: string, change: LedgerChange): Promise<void> {
        const item = this.journal.record.autonomy.interventions.get(id);
        const { now } = this.journal;
        item.recheck(now);
        item.resolve(now, basis);
        await this.#save(item.snapshot(), [change]);
    }
    async reject(id: string, reason: string): Promise<void> {
        const item = this.journal.record.autonomy.interventions.get(id);
        item.reject(this.journal.now, reason);
        await this.#save(item.snapshot());
    }
    async close(id: string, decision: 'defer' | 'cancel'): Promise<void> {
        const item = this.journal.record.autonomy.interventions.get(id);
        // The check that was running ended with its process.
        const cut = decision === 'defer' && item.snapshot().status === 'Rechecking';
        if (cut) item.reject(this.journal.now, 'interrupted');
        if (decision === 'defer') item.defer(this.journal.now, '사용자가 보류함');
        else item.cancel(this.journal.now, '사용자가 요청을 닫음');
        await this.#save(item.snapshot());
    }
    async #save(record: InterventionRecord, more: readonly LedgerChange[] = []): Promise<void> {
        await this.journal.commit('InterventionChanged', [
            { type: 'intervention', record },
            ...more,
        ]);
    }
}
