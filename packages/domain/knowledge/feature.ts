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
import { DRAWN, category, describe, type Control } from './identity.js';
import type { FeatureMemento } from './memento.js';

type Check = FeatureRecord['checks'][number];
type Sets = Pick<
    FeatureRecord,
    | 'constraints'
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

type Profile = Pick<
    FeatureMemento,
    'id' | 'digest' | 'origin' | 'name' | 'context' | 'description' | 'category'
>;
type Outcome = FeatureMemento['outcomes'][number];
function outcomeKey({ from, to, actionId, effect }: Outcome): string {
    return JSON.stringify([from, actionId, to, effect]);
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
    readonly #outcomes = new Map<string, Outcome>();
    readonly #roles = new Set<string>();
    readonly #profile: Profile;

    private constructor(profile: Profile, claims = new Claims(profile.id)) {
        this.#profile = profile;
        this.#claims = claims;
    }

    static create(
        { id, digest, origin }: Pick<Profile, 'id' | 'digest' | 'origin'>,
        { action, context }: Control
    ): Feature {
        const name = action.name || action.role || action.kind;
        return new Feature({
            id,
            digest,
            origin,
            name,
            context,
            description: describe({ action, context }),
            category: category(action),
        });
    }

    static restore(saved: FeatureMemento): Feature {
        const { id, digest, origin, name, context, description, category } = saved;
        const feature = new Feature(
            { id, digest, origin, name, context, description, category },
            Claims.restore(id, saved.claims)
        );
        feature.#fill(saved);
        for (const path of saved.paths) feature.#path(path);
        feature.#checks.push(...saved.checks);
        for (const { claimId, ...proposal } of saved.proposals)
            feature.#proposals.set(claimId, proposal);
        for (const { attemptId, evidenceIds } of saved.observations)
            feature.#observations.set(attemptId, evidenceIds);
        for (const outcome of saved.outcomes) feature.#outcomes.set(outcomeKey(outcome), outcome);
        return feature;
    }

    #fill(saved: FeatureMemento): void {
        const sets: readonly (readonly [Set<string>, readonly string[]])[] = [
            [this.#aliases, saved.aliases],
            [this.#actions, saved.actionIds],
            [this.#preparatory, saved.preparatoryIds],
            [this.#states, saved.stateIds],
            [this.#preconditions, saved.preconditions],
            [this.#inputs, saved.inputs],
            [this.#constraints, saved.constraints],
            [this.#observed, saved.observedEffects],
            [this.#sideEffects, saved.sideEffects],
            [this.#evidence, saved.evidenceIds],
            [this.#roles, saved.roles],
        ];
        for (const [target, values] of sets) for (const value of values) target.add(value);
    }

    get id(): string {
        return this.#profile.id;
    }

    get name(): string {
        return this.#profile.name;
    }

    get drawn(): boolean {
        return this.#profile.category === DRAWN;
    }
    /** A drawn shape is a candidate until one of its uses is known to have had a result. */
    presumed(confirmed: ReadonlySet<string>): boolean {
        return this.drawn && [...this.#actions].every((actionId) => !confirmed.has(actionId));
    }

    memento(): FeatureMemento {
        return {
            ...this.#profile,
            ...this.#sets(),
            aliases: [...this.#aliases],
            roles: [...this.#roles],
            preparatoryIds: [...this.#preparatory],
            claims: this.#claims.snapshot(),
            checks: this.#checks.map((check) => ({ ...check })),
            proposals: [...this.#proposals].map(([claimId, item]) => ({ ...item, claimId })),
            observations: [...this.#observations].map(([attemptId, evidenceIds]) => ({
                attemptId,
                evidenceIds: [...evidenceIds],
            })),
            outcomes: [...this.#outcomes.values()].map((outcome) => ({ ...outcome })),
        };
    }

    discover(state: UIState, control: Control, role: string): void {
        const { action, context, operations } = control;
        this.#roles.add(role);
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
                [context, action.role, action.name].filter(Boolean).join(' · ') || action.kind,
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
        const { from, to, actionId, effect } = edge;
        const key = outcomeKey(edge);
        if (attempt.kind === 'replay' && this.#outcomes.has(key))
            this.#claims.add({ ...basis, level: 'Reproduced', statement: effect });
        this.#outcomes.set(key, { from, to, actionId, effect });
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

    #sets(): Sets {
        return {
            actionIds: [...this.#actions],
            stateIds: [...this.#states],
            preconditions: [...this.#preconditions],
            inputs: [...this.#inputs],
            constraints: [...this.#constraints],
            observedEffects: [...this.#observed],
            sideEffects: [...this.#sideEffects],
            evidenceIds: [...this.#evidence],
            paths: [...this.#paths.values()].map((path) => [...path]),
        };
    }

    #hypotheses(): Pick<FeatureRecord, 'aliases' | 'expectedEffects'> {
        const aliases = new Set(this.#aliases);
        const expected = new Set<string>();
        for (const proposal of this.#proposals.values()) {
            if (proposal.name !== this.name) addAll(aliases, [proposal.name]);
            addAll(expected, [proposal.expectedEffect]);
        }
        return { aliases: [...aliases], expectedEffects: [...expected] };
    }

    /** Roles are reported only when the run observed the service in more than one. */
    snapshot(withRoles: boolean): FeatureRecord {
        const levels = this.#claims.levels();
        const latest = [...this.#proposals.values()].findLast(
            (item) => item.category.trim() !== ''
        );
        const { id, name, context, category, description } = this.#profile;
        return {
            id,
            name,
            context,
            category: latest?.category ?? category,
            description,
            levels,
            verdict: this.#checks.at(-1)?.verdict ?? 'UNCHECKED',
            confidence: confidence(levels),
            claims: this.#claims.snapshot(),
            checks: this.#checks.map((check) => ({ ...check })),
            ...this.#hypotheses(),
            ...this.#sets(),
            ...(withRoles ? { roles: [...this.#roles] } : {}),
        };
    }
}
