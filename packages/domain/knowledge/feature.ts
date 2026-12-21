import type {
    ActionSpec,
    Attempt,
    FeatureRecord,
    Level,
    Proposal,
    Transition,
    UIState,
} from '@ade/contracts';
import { Claims } from './claims.js';
import { category, type Control } from './identity.js';

type Check = FeatureRecord['checks'][number];
type Details = Pick<
    FeatureRecord,
    | 'aliases'
    | 'constraints'
    | 'expectedEffects'
    | 'preconditions'
    | 'inputs'
    | 'paths'
    | 'actionIds'
    | 'stateIds'
    | 'observedEffects'
    | 'sideEffects'
    | 'evidenceIds'
>;

function confidence(levels: readonly Level[]): number {
    if (levels.includes('Verified')) return 1;
    if (levels.includes('Reproduced')) return 0.9;
    if (levels.includes('Observed')) return 0.8;
    if (levels.includes('Executed')) return 0.6;
    return levels.includes('Discovered') ? 0.4 : 0.2;
}

function addAll(target: Set<string>, values: readonly string[]): void {
    for (const value of values) if (value.trim() !== '') target.add(value.slice(0, 4096));
}

export class Feature {
    readonly #claims: Claims;
    readonly #aliases = new Set<string>();
    readonly #actions = new Set<string>();
    readonly #preparatory = new Set<string>();
    readonly #states = new Set<string>();
    readonly #paths = new Map<string, readonly string[]>();
    readonly #checks: Check[] = [];
    readonly #preconditions = new Set<string>();
    readonly #inputs = new Set<string>();
    readonly #constraints = new Set<string>();
    readonly #proposals = new Map<string, Proposal>();
    readonly #observed = new Set<string>();
    readonly #sideEffects = new Set<string>();
    readonly #evidence = new Set<string>();
    readonly #observations = new Map<string, readonly string[]>();
    readonly #replayKeys = new Set<string>();
    readonly name: string;
    readonly context: string;
    readonly #description: string;
    readonly #category: string;

    constructor(
        readonly id: string,
        action: ActionSpec
    ) {
        this.name = action.name || action.role || action.kind;
        this.context = action.context;
        this.#description = [this.context, this.name, action.role]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 4096);
        this.#category = category(action);
        this.#claims = new Claims(id);
    }

    discover(state: UIState, control: Control): void {
        const { action, operations } = control;
        this.#states.add(state.id);
        this.#path(state.path);
        addAll(this.#evidence, state.evidenceIds);
        addAll(this.#preconditions, [state.template, ...state.observation.dialogs]);
        if (action.name !== this.name) addAll(this.#aliases, [action.name]);
        for (const item of operations) this.#operation(item, action.submit === true);
        this.#claims.add({
            level: 'Discovered',
            origin: 'browser',
            attemptId: null,
            statement:
                [action.context, action.role, action.name].filter(Boolean).join(' · ') ||
                action.kind,
            evidenceIds: state.evidenceIds,
        });
    }

    #operation(item: ActionSpec, submitsForm: boolean): void {
        this.#actions.add(item.id);
        addAll(this.#constraints, item.constraints ?? []);
        if (item.kind === 'fill' || item.kind === 'select') {
            const detail = item.option ?? item.fieldType;
            addAll(this.#inputs, [detail === undefined ? item.name : item.name + ' · ' + detail]);
            if (submitsForm) this.#preparatory.add(item.id);
        }
    }

    infer(proposal: Proposal, state: UIState, mergeCandidate: string | null): void {
        const merge = mergeCandidate === null ? '' : '병합 후보 ' + mergeCandidate;
        const id = this.#claims.add({
            origin: 'inference',
            level: 'Inferred',
            attemptId: null,
            statement: [proposal.name, proposal.category, proposal.expectedEffect, merge]
                .filter(Boolean)
                .join(' · '),
            evidenceIds: state.evidenceIds,
        });
        if (id !== undefined) this.#proposals.set(id, { ...proposal });
    }

    recordObservation(attempt: Attempt, edge: Transition, before: UIState, after: UIState): void {
        this.#path([...before.path, attempt.actionId]);
        const evidenceIds = [
            ...new Set([...before.evidenceIds, ...edge.evidenceIds, ...after.evidenceIds]),
        ];
        addAll(this.#evidence, evidenceIds);
        // Filling a required field alone does not demonstrate that a form was submitted.
        if (this.#preparatory.has(attempt.actionId)) return;
        const basis = { evidenceIds, attemptId: attempt.id, origin: 'browser' } as const;
        this.#claims.add({
            ...basis,
            level: 'Executed',
            statement: '조작 전달 · ' + attempt.actionId,
        });
        if (edge.effect.trim() === '' || !before.observation.stable || !after.observation.stable)
            return;
        this.#observations.set(attempt.id, evidenceIds);
        this.#observed.add(edge.effect);
        this.#claims.add({ ...basis, level: 'Observed', statement: edge.effect });
        if (['create', 'update', 'delete', 'external'].includes(attempt.effect))
            this.#sideEffects.add(attempt.effect + ' (서버 반영 미확인)');
        const key = JSON.stringify([edge.from, edge.actionId, edge.to, edge.effect]);
        if (attempt.kind === 'replay' && this.#replayKeys.has(key))
            this.#claims.add({ ...basis, level: 'Reproduced', statement: edge.effect });
        this.#replayKeys.add(key);
    }

    verify(check: Check): void {
        const { attemptId, verdict, ruleId, ruleVersion } = check;
        const evidenceIds = this.#observations.get(attemptId);
        if (
            !evidenceIds ||
            !/^[a-zA-Z0-9_-]{1,128}$/u.test(ruleId) ||
            !Number.isSafeInteger(ruleVersion) ||
            ruleVersion < 1 ||
            verdict === 'UNCHECKED'
        )
            throw new Error('Invalid verification basis');
        this.#checks.push({ ...check });
        if (verdict === 'PASS')
            this.#claims.add({
                level: 'Verified',
                origin: 'rule',
                attemptId,
                statement: ruleId + ' v' + String(ruleVersion) + ' PASS',
                evidenceIds,
            });
    }

    retract(claimId: string, reason: string): void {
        this.#claims.retract(claimId, reason);
        this.#proposals.delete(claimId);
    }

    #path(ids: readonly string[]): void {
        this.#paths.set(JSON.stringify(ids), [...ids]);
    }

    #details(): Details {
        const aliases = new Set(this.#aliases);
        const expected = new Set<string>();
        for (const proposal of this.#proposals.values()) {
            if (proposal.name !== this.name) addAll(aliases, [proposal.name]);
            addAll(expected, [proposal.expectedEffect]);
        }
        return {
            aliases: [...aliases],
            actionIds: [...this.#actions],
            stateIds: [...this.#states],
            preconditions: [...this.#preconditions],
            inputs: [...this.#inputs],
            constraints: [...this.#constraints],
            expectedEffects: [...expected],
            observedEffects: [...this.#observed],
            sideEffects: [...this.#sideEffects],
            evidenceIds: [...this.#evidence],
            paths: [...this.#paths.values()].map((path) => [...path]),
        };
    }

    snapshot(): FeatureRecord {
        const levels = this.#claims.levels();
        const latest = [...this.#proposals.values()].findLast(
            (item) => item.category.trim() !== ''
        );
        return {
            id: this.id,
            name: this.name,
            context: this.context,
            category: latest?.category ?? this.#category,
            description: this.#description,
            levels,
            verdict: this.#checks.at(-1)?.verdict ?? 'UNCHECKED',
            confidence: confidence(levels),
            claims: this.#claims.snapshot(),
            checks: this.#checks.map((check) => ({ ...check })),
            ...this.#details(),
        };
    }
}
