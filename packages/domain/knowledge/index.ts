import { createHash } from 'node:crypto';
import type {
    Attempt,
    Evidence,
    FeatureRecord,
    FeatureRelation,
    Proposal,
    ReportView,
    Scope,
    Transition,
    UIState,
} from '@ade/contracts';
import { EvidenceSet } from './claims.js';
import { Feature } from './feature.js';
import { controls, supportingAction, type Control } from './identity.js';
import { Relations } from './relations.js';

type Discovery = ReportView['discoveries'][number];
type Graph = Pick<ReportView, 'features' | 'relations' | 'discoveries'>;

export class FeatureMap {
    readonly #features = new Map<string, Feature>();
    readonly #targets = new Map<string, Feature>();
    readonly #discoveries = new Map<string, Discovery>();
    readonly #bindings = new Map<string, Map<string, string>>();
    readonly #attempts = new Map<string, string>();
    readonly #relations = new Relations();
    readonly #serviceId: string;
    readonly #namespace: string;
    #runId: string | undefined;

    constructor(scope: Scope) {
        this.#serviceId = scope.serviceId;
        this.#namespace = JSON.stringify([scope.serviceId, scope.environment, scope.role]);
    }

    discover(state: UIState, evidence: readonly Evidence[], proposals: readonly Proposal[]): void {
        const basis = new EvidenceSet(this.#serviceId, this.#runId, evidence);
        basis.require(state.evidenceIds);
        this.#runId = basis.runId;
        const bindings = new Map<string, string>();
        for (const control of controls(state)) {
            const feature = this.#register(control);
            feature.discover(state, control);
            for (const action of control.operations) bindings.set(action.id, feature.id);
        }
        this.#bindings.set(state.id, bindings);
        for (const proposal of proposals) {
            const id = bindings.get(proposal.candidateId);
            if (id === undefined) continue;
            const target = proposal.mergeWith;
            const candidate =
                target !== null && target !== id && this.#features.has(target) ? target : null;
            this.#require(id).infer(proposal, state, candidate);
        }
    }

    #register(control: Control): Feature {
        const { target, key, action } = control;
        let feature = this.#targets.get(target);
        if (!feature) {
            const digest = createHash('sha256')
                .update(this.#namespace)
                .update(target)
                .digest('hex');
            const id = 'f_' + digest.slice(0, 24);
            if (this.#features.has(id)) throw new Error('Feature identity collision');
            feature = new Feature(id, action);
            this.#features.set(id, feature);
            this.#targets.set(target, feature);
        }
        if (!this.#discoveries.has(key))
            this.#discoveries.set(key, {
                id: 'd' + String(this.#discoveries.size + 1),
                name: action.name || feature.name,
                context: action.context,
                featureId: feature.id,
            });
        return feature;
    }

    #require(id: string): Feature {
        const feature = this.#features.get(id);
        if (!feature) throw new Error('Unknown feature');
        return feature;
    }

    featureId(stateId: string, actionId: string): string | null {
        return this.#bindings.get(stateId)?.get(actionId) ?? null;
    }

    #target(attempt: Attempt, edge: Transition, before: UIState, after: UIState): Feature | null {
        const id = this.featureId(before.id, attempt.actionId);
        if (
            attempt.featureId !== id ||
            attempt.from !== before.id ||
            edge.attemptId !== attempt.id ||
            edge.actionId !== attempt.actionId ||
            edge.from !== before.id ||
            edge.to !== after.id ||
            !this.#bindings.has(after.id) ||
            !this.#bindings.has(before.id) ||
            attempt.status !== 'Observed'
        )
            throw new Error('Inconsistent transition');
        if (id === null) {
            const operation = before.observation.actions.find(
                (item) => item.id === attempt.actionId
            );
            if (operation && supportingAction(operation)) return null;
            throw new Error('Unknown operation');
        }
        return this.#require(id);
    }

    record(
        attempt: Attempt,
        edge: Transition,
        before: UIState,
        after: UIState,
        evidence: readonly Evidence[]
    ): void {
        const feature = this.#target(attempt, edge, before, after);
        const basis = new EvidenceSet(this.#serviceId, this.#runId, evidence);
        basis.require(before.evidenceIds);
        basis.require(after.evidenceIds);
        basis.require(attempt.evidenceIds);
        basis.require(edge.evidenceIds);
        const key = JSON.stringify([attempt, edge, before.evidenceIds, after.evidenceIds]);
        const prior = this.#attempts.get(attempt.id);
        if (prior === key) return;
        if (prior !== undefined) throw new Error('Conflicting attempt');
        this.#attempts.set(attempt.id, key);
        if (feature === null) return;
        feature.recordObservation(attempt, edge, before, after);
        if (edge.effect.trim() !== '' && before.observation.stable && after.observation.stable)
            this.#relations.connect(feature.id, edge.actionId, before, after, (stateId, actionId) =>
                this.featureId(stateId, actionId)
            );
    }

    link(relation: FeatureRelation): void {
        this.#require(relation.from);
        this.#require(relation.to);
        this.#relations.link(relation);
    }

    verify(featureId: string, check: FeatureRecord['checks'][number]): void {
        this.#require(featureId).verify(check);
    }

    retract(featureId: string, claimId: string, reason: string): void {
        this.#require(featureId).retract(claimId, reason);
    }

    snapshot(): Graph {
        return {
            features: [...this.#features.values()].map((feature) => feature.snapshot()),
            relations: this.#relations.snapshot(),
            discoveries: [...this.#discoveries.values()].map((discovery) => ({ ...discovery })),
        };
    }
}
