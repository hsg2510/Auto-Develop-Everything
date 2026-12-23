import type { Condition, Decision, Effect, InterventionRecord, LedgerChange } from '@ade/contracts';
import { changeable } from '@ade/contracts';
import type { RunJournal } from './journal.js';
import type { Navigator } from './navigator.js';
import type { RequestDesk } from './requests.js';
import type { SessionDesk } from './sessions.js';
import type { WriteDesk } from './writes.js';

type Verdict =
    | { readonly met: true; readonly basis: string; readonly changes: readonly LedgerChange[] }
    | { readonly met: false; readonly reason: string };
const no = (reason: string): Verdict => ({ met: false, reason });
const yes = (basis: string, changes: readonly LedgerChange[] = []): Verdict => ({
    met: true,
    basis,
    changes,
});

/** Checks what the user reports. Only what the browser confirms resolves a request. */
export class RequestResolver {
    constructor(
        private readonly journal: RunJournal,
        private readonly requests: RequestDesk,
        private readonly sessions: SessionDesk,
        private readonly writes: WriteDesk
    ) {}
    async handle(navigator: Navigator, requestId: string, decision: Decision): Promise<void> {
        const item = this.requests.open().find(({ id }) => id === requestId);
        // Another terminal may have settled it in the meantime.
        if (!item) return;
        if (decision === 'defer' || decision === 'cancel') {
            await this.#close(item, decision);
            return;
        }
        const { type } = item.condition;
        if ((decision === 'approve') !== (type === 'permission' || type === 'payment')) {
            this.journal.record.warn('request-decision-mismatch');
            return;
        }
        await this.requests.submit(
            requestId,
            decision === 'login' ? '사용자가 직접 로그인을 시작함' : '사용자가 재확인을 요청함'
        );
        if (item.condition.type === 'session') {
            await this.#session(navigator, item, decision === 'login');
            return;
        }
        const verdict = await this.#verify(navigator, item.condition);
        await (verdict.met
            ? this.requests.resolve(requestId, verdict.basis, [
                  ...verdict.changes,
                  ...this.#satisfied(requestId),
              ])
            : this.requests.reject(requestId, verdict.reason));
    }
    async #close(item: InterventionRecord, decision: 'defer' | 'cancel'): Promise<void> {
        if (item.status === 'Deferred' && decision === 'defer') return;
        await this.requests.close(item.id, decision);
        const { requirements } = this.journal.record.autonomy;
        const need = requirements.open().find(({ requestId }) => requestId === item.id);
        if (decision === 'cancel' && need)
            await this.journal.commit('PlanChanged', [
                { type: 'requirement', record: requirements.giveUp(need.id) },
            ]);
    }
    // A verified session resolves the request itself, together with the session record.
    async #session(navigator: Navigator, { id }: InterventionRecord, attended: boolean) {
        await this.sessions.establish(navigator, attended);
        const { interventions } = this.journal.record.autonomy;
        if (interventions.get(id).snapshot().status === 'Rechecking')
            await this.requests.reject(id, 'login-not-confirmed');
    }
    #satisfied(requestId: string): readonly LedgerChange[] {
        const { requirements } = this.journal.record.autonomy;
        return requirements
            .open()
            .filter((need) => need.requestId === requestId)
            .map(({ id }) => ({
                type: 'requirement',
                record: requirements.satisfy(id, 'user', null),
            }));
    }
    async #verify(navigator: Navigator, condition: Condition): Promise<Verdict> {
        switch (condition.type) {
            case 'permission': {
                return this.#permit(condition.effect);
            }
            case 'payment': {
                return yes('사용자가 이 결제 동작의 실행을 승인함');
            }
            case 'marker': {
                const resource = await this.writes.recheck(navigator, condition.attemptId);
                return resource
                    ? yes('표식이 일치하는 레코드 한 건을 확인함', [
                          { type: 'resource', record: resource },
                      ])
                    : no('record-not-confirmed');
            }
            case 'session': {
                return no('login-not-confirmed');
            }
            case 'access':
            case 'control': {
                return this.#visit(navigator, condition);
            }
        }
    }
    #permit(effect: Effect): Verdict {
        const { scope } = this.journal.record.plan;
        if (!changeable(scope)) return no('isolation-required');
        const basis =
            scope.liveChanges === true
                ? '데이터 변경을 허용한 실행임을 확인함'
                : '격리된 sandbox 실행임을 확인함';
        return yes(basis, [{ type: 'policy', effect, change: 'grant' }]);
    }
    async #visit(
        navigator: Navigator,
        { type, location, actionId }: Extract<Condition, { type: 'access' | 'control' }>
    ): Promise<Verdict> {
        const outcome = await navigator.travel(location.role, location.path);
        const observation = navigator.position?.state.observation;
        if (outcome.status !== 'done' || !observation) return no('screen-unavailable');
        if (type === 'access') {
            const kind = observation.access?.kind;
            return kind === 'forbidden' || kind === 'login-required'
                ? no('still-' + kind)
                : yes('접근 제한 없이 화면이 열림');
        }
        const control = observation.actions.find((action) => action.id === actionId);
        if (!control) return no('control-missing');
        return control.disabled ? no('control-disabled') : yes('컨트롤이 활성화됨');
    }
}
