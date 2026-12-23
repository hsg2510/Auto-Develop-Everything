import type {
    ActionSpec,
    ExperimentRecord,
    InterventionRecord,
    LedgerChange,
    PlanRecord,
    RequirementRecord,
    UIState,
    Attempt,
} from '@ade/contracts';
import { changeable } from '@ade/contracts';
import {
    boundaryInputs,
    findRequirements,
    isApproval,
    planScenarios,
    statesFor,
    supplierFor,
    type PlanProposal,
} from '@ade/scenarios';
import { ideasFrom } from '@ade/source';
import type { RunJournal } from './journal.js';
import type { Navigator } from './navigator.js';
import type { RequestDesk } from './requests.js';
import { digest } from './rules.js';
import { POSTPONED, accountLock } from './scheduler.js';

/** Finds further work once the visible controls are used up: scenarios and missing data. */
export class Frontier {
    #plannedAt = -1;
    // Records that existed when a requirement was last looked at.
    readonly #checked = new Map<string, number>();
    constructor(
        private readonly journal: RunJournal,
        private readonly requests: RequestDesk
    ) {}
    #roles(): readonly string[] {
        const { record } = this.journal;
        return [
            ...new Set(record.states.all().map((state) => state.role ?? record.plan.scope.role)),
        ];
    }
    /** Settings that the code of the service asks for together. */
    #premises(role: string): readonly PlanProposal[] {
        const { states, plan } = this.journal.record;
        return plan.source ? ideasFrom(plan.source, statesFor(role, states.all())) : [];
    }
    #scenarios(role: string): readonly PlanRecord[] {
        const { record } = this.journal;
        return planScenarios({
            runId: record.plan.runId,
            role,
            states: record.states.all(),
            transitions: record.transitions(),
            features: record.map.snapshot().features,
            proposals: record.ideas(),
            premises: this.#premises(role),
            owned: record.autonomy.resources.markers(),
            known: record.autonomy.plans.snapshot().map(({ id }) => id),
            sent: record.writes.controls(),
            harmless: record.writes.harmless(),
            experiments: record.plan.profile !== 'quick',
            live: record.scope.liveChanges === true,
        });
    }
    /** Plans again only when something was discovered since the last time. */
    async plan(): Promise<boolean> {
        const { record } = this.journal;
        const states = record.states.all();
        // A finished experiment can ask for the next one without having found anything new.
        const done = record.autonomy.plans.snapshot().filter((p) => p.status !== 'Planned');
        const seen = states.length + record.autonomy.resources.snapshot().length + done.length;
        if (seen === this.#plannedAt) return false;
        this.#plannedAt = seen;
        const added = this.#roles().flatMap((role) =>
            record.autonomy.plans.add(this.#scenarios(role).filter((plan) => !record.repeats(plan)))
        );
        const changes = added.map((item): LedgerChange => ({ type: 'plan', record: item }));
        if (changes.length === 0) return false;
        await this.journal.commit('PlanChanged', changes);
        return true;
    }

    /** Nobody but another person can approve, so that question does not wait for other work. */
    async askApprovals(): Promise<void> {
        for (const item of this.journal.record.autonomy.requirements.open())
            if (item.status === 'Open' && isApproval(item) && !this.#available(item))
                await this.#ask(item);
    }
    /** Looks for data that others need: existing, created by this run, or asked from the user. */
    async supply(navigator: Navigator): Promise<boolean> {
        const { requirements } = this.journal.record.autonomy;
        for (const item of requirements.open()) {
            // Data can still turn up after the user was asked for it. An approval cannot.
            if (item.status !== 'Open' && isApproval(item)) continue;
            if (await this.#provide(navigator, item)) return true;
        }
        return false;
    }
    async #provide(navigator: Navigator, item: RequirementRecord): Promise<boolean> {
        // Another worker may have just created the data and still be confirming it.
        if (!this.journal.leases.available('', [accountLock(item.role)])) return false;
        const { record } = this.journal;
        const count = record.autonomy.resources.snapshot().length;
        if (!this.#available(item) && count > 0 && this.#checked.get(item.id) !== count) {
            this.#checked.set(item.id, count);
            const path = record.pathTo(item.stateId);
            if (path) await navigator.travel(item.role, path);
        }
        if (this.#available(item)) return this.#satisfy(item);
        if (item.status === 'Open' && !this.#creatable(item)) await this.#ask(item);
        return false;
    }
    async #satisfy({ id }: RequirementRecord): Promise<boolean> {
        const { requirements, resources, interventions } = this.journal.record.autonomy;
        // An answer may have settled it while this browser was on its way.
        const item = requirements.open().find((other) => other.id === id);
        if (!item) return false;
        const request =
            item.requestId === null ? undefined : interventions.get(item.requestId).snapshot();
        // An answer that is being checked, or that the user postponed, decides on its own.
        if (request && request.status !== 'Waiting' && request.status !== 'Resolved') return false;
        const resource = resources.snapshot().at(-1);
        const source = resource ? 'synthetic' : 'existing';
        const record = requirements.satisfy(id, source, resource?.id ?? null);
        const change = { type: 'requirement', record } as const;
        await (request?.status === 'Waiting'
            ? this.requests.withdraw(request.id, '탐색 중 필요한 데이터를 화면에서 확인함', change)
            : this.journal.commit('PlanChanged', [change]));
        return true;
    }
    #available({ role, actionId, stateId, subject }: RequirementRecord): boolean {
        const { record } = this.journal;
        const template = record.states.get(stateId)?.template;
        const states = record.states
            .all()
            .filter((state) => (state.role ?? record.plan.scope.role) === role);
        if (actionId !== null)
            return states.some(({ observation }) =>
                observation.actions.some((a) => a.id === actionId && !a.disabled)
            );
        const latest = states.findLast((state) => state.template === template);
        return (
            latest !== undefined &&
            latest.id !== stateId &&
            findRequirements(latest, role).every((signal) => signal.subject !== subject)
        );
    }
    #creatable(item: RequirementRecord): boolean {
        const { record } = this.journal;
        const supplier = supplierFor(item, record.states.all());
        if (!supplier || !changeable(record.scope)) return false;
        const { stateId, actionId } = supplier;
        // The earlier run has shown what follows, so nobody needs to provide the data now.
        const known = record.scheduler
            .heldFor(POSTPONED)
            .some((entry) => entry.stateId === stateId && entry.actionId === actionId);
        return known || record.scheduler.waits(stateId, actionId);
    }
    #asked({ role, actionId }: RequirementRecord): InterventionRecord | undefined {
        const { interventions } = this.journal.record.autonomy;
        return interventions
            .open()
            .find(
                ({ condition }) =>
                    condition.type === 'control' &&
                    condition.actionId === actionId &&
                    condition.location.role === role
            );
    }
    async #ask(item: RequirementRecord): Promise<void> {
        const { record } = this.journal;
        const { requirements } = record.autonomy;
        const path = record.pathTo(item.stateId);
        const { role, stateId, actionId } = item;
        const changes: LedgerChange[] = [];
        if (actionId !== null && path) {
            const affected = [{ stateId, actionId }];
            const condition = {
                type: 'control',
                location: { role, stateId, path },
                actionId,
            } as const;
            const kind = isApproval(item) ? 'ApprovalRequired' : 'DataRequired';
            const reason = item.basis || item.subject;
            changes.push(...this.requests.raise({ kind, reason, condition, affected }));
        }
        const request = this.#asked(item);
        const next = request
            ? requirements.request(item.id, request.id)
            : requirements.giveUp(item.id);
        await this.journal.commit('InterventionChanged', [
            ...changes,
            { type: 'requirement', record: next },
        ]);
    }

    /** One question per control, wherever it appears. Nothing is paid without an answer. */
    async askPayments(): Promise<void> {
        const { record } = this.journal;
        const asked = new Set(
            record.autonomy.interventions
                .snapshot()
                .flatMap(({ condition: c }) => (c.type === 'payment' ? [c.actionId] : []))
        );
        for (const { stateId, actionId } of record.scheduler.heldFor('payment-confirmation')) {
            if (asked.has(actionId)) continue;
            const state = record.states.get(stateId);
            const path = state && record.pathTo(state.id);
            const action = state?.observation.actions.find(({ id }) => id === actionId);
            if (!state || !path || !action) continue;
            asked.add(actionId);
            const role = state.role ?? record.plan.scope.role;
            const changes = this.requests.raise({
                kind: 'PaymentConfirmation',
                reason: '결제와 관련된 동작입니다: ' + (action.name || action.role),
                condition: {
                    type: 'payment',
                    location: { role, stateId: state.id, path },
                    actionId,
                },
                affected: [{ stateId, actionId }],
            });
            await this.journal.commit('InterventionChanged', changes);
        }
    }
    /** In interactive mode the user may extend the policy, but only for an isolated sandbox. */
    async askPermissions(): Promise<void> {
        const { record } = this.journal;
        const { mode, scope } = record.plan;
        if (mode !== 'interactive' || !scope.isolated || scope.environment !== 'sandbox') return;
        for (const effect of ['input', 'create', 'update', 'delete', 'unknown'] as const) {
            const affected = record.scheduler
                .heldFor('permission-' + effect)
                .slice(0, 50)
                .map(({ stateId, actionId }) => ({ stateId, actionId }));
            if (affected.length === 0) continue;
            const changes = this.requests.raise({
                kind: 'WriteConfirmation',
                reason: '실행 정책이 허용하지 않은 효과입니다: ' + effect,
                condition: { type: 'permission', effect },
                affected,
            });
            if (changes.length > 0) await this.journal.commit('InterventionChanged', changes);
        }
    }
}

/** Compares what the page says about a boundary value with the constraint it declares. */
export function experiment(
    journal: RunJournal,
    before: { state: UIState; action: ActionSpec },
    after: UIState,
    attempt: Attempt
): readonly LedgerChange[] {
    const { action, state } = before;
    const { input } = attempt;
    const sample = boundaryInputs(action).find((s) => s.input.partition === input?.partition);
    if (!input || !sample) return [];
    const field = after.observation.actions.find((a) => a.id === action.id);
    // An empty field looks the same before and after, so only a complaint proves something.
    const visible = field?.filled === true ? 'accepted' : 'inconclusive';
    const outcome = field?.invalid === true ? 'rejected' : visible;
    const record: ExperimentRecord = {
        id: 'exp-' + digest([state.id, action.id, input.partition]),
        stateId: state.id,
        actionId: action.id,
        field: action.name,
        constraint: sample.constraint,
        partition: input.partition,
        expected: sample.expected,
        outcome,
        attemptId: attempt.id,
        evidenceIds: attempt.evidenceIds,
    };
    return [{ type: 'experiment', record }, ...decided(journal, record)];
}
function decided(journal: RunJournal, result: ExperimentRecord): readonly LedgerChange[] {
    const { outcome, expected, actionId, constraint, evidenceIds } = result;
    if (outcome === 'inconclusive') return [];
    const status = outcome === expected + 'ed' ? 'Supported' : 'Refuted';
    return journal.record.autonomy
        .openHypotheses(actionId)
        .filter(({ rule, origin }) => origin === 'rule' && rule.includes(constraint))
        .map((item) => ({ type: 'hypothesis', record: { ...item, status, evidenceIds } }));
}
