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
import { controls, sha256, supportingAction, type Control } from './identity.js';
import { discoveryId, featureIdOf, parseMemento, type FeatureMapMemento } from './memento.js';
import { Relations } from './relations.js';
export type { FeatureMapMemento, FeatureMemento } from './memento.js';
export { Baseline, Revisit, type Occasion } from './baseline.js';
export { compareRuns, type EarlierRun } from './comparison.js';
export { outcomeOf } from './outcomes.js';

type Discovery = ReportView['discoveries'][number];
type Graph = Pick<ReportView, 'features' | 'relations' | 'discoveries'>;

export class FeatureMap {
    readonly #features = new Map<string, Feature>();
    // Identities and attempts are kept as hashes. A checkpoint would otherwise repeat every label.
    readonly #targets = new Map<string, Feature>();
    readonly #discoveries = new Map<string, Discovery>();
    readonly #bindings = new Map<string, Map<string, string>>();
    readonly #attempts = new Map<string, string>();
    readonly #relations = new Relations();
    readonly #roles = new Set<string>();
    readonly #serviceId: string;
    readonly #role: string;
    readonly #namespace: string;
    #runId: string | undefined;
    // Drawn shapes that proved to be controls. Derived from the transitions, never saved.
    #confirmed: ReadonlySet<string> = new Set();

    constructor(scope: Scope) {
        this.#serviceId = scope.serviceId;
        this.#role = scope.role;
        this.#namespace = JSON.stringify([scope.serviceId, scope.environment, scope.role]);
    }

    static restore(scope: Scope, value: unknown): FeatureMap {
        const saved = parseMemento(value);
        const map = new FeatureMap(scope);
        if (saved.namespace !== map.#namespace)
            throw new Error('Feature map belongs to a different scope');
        map.#runId = saved.runId ?? undefined;
        for (const role of saved.roles) map.#roles.add(role);
        for (const item of saved.features) {
            const feature = Feature.restore(item);
            map.#features.set(feature.id, feature);
            map.#targets.set(item.digest, feature);
        }
        for (const { digest, ...discovery } of saved.discoveries)
            map.#discoveries.set(digest, discovery);
        for (const { stateId, actions } of saved.bindings)
            map.#bindings.set(stateId, new Map(actions.map((a) => [a.actionId, a.featureId])));
        for (const { id, digest } of saved.attempts) map.#attempts.set(id, digest);
        // Linking again rebuilds the hierarchy index and rejects unknown ends and cycles.
        for (const relation of saved.relations) map.link(relation);
        return map;
    }

    memento(): FeatureMapMemento {
        return {
            version: 1,
            namespace: this.#namespace,
            runId: this.#runId ?? null,
            roles: [...this.#roles],
            features: [...this.#features.values()].map((feature) => feature.memento()),
            discoveries: [...this.#discoveries].map(([digest, item]) => ({ ...item, digest })),
            bindings: [...this.#bindings].map(([stateId, actions]) => ({
                stateId,
                actions: [...actions].map(([actionId, featureId]) => ({ actionId, featureId })),
            })),
            attempts: [...this.#attempts].map(([id, digest]) => ({ id, digest })),
            relations: this.#relations.snapshot(),
        };
    }

    discover(state: UIState, evidence: readonly Evidence[], proposals: readonly Proposal[]): void {
        const basis = new EvidenceSet(this.#serviceId, this.#runId, evidence);
        basis.require(state.evidenceIds);
        this.#runId = basis.runId;
        if (state.role !== undefined) this.#roles.add(state.role);
        const bindings = new Map<string, string>();
        for (const control of controls(state)) {
            const feature = this.#register(control);
            feature.discover(state, control, state.role ?? this.#role);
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
        const { target, key, action, context } = control;
        const digest = sha256(this.#namespace, target);
        let feature = this.#targets.get(digest);
        if (!feature) {
            const origin = sha256(this.#namespace, control.origin);
            const id = featureIdOf(origin);
            if (this.#features.has(id)) throw new Error('Feature identity collision');
            feature = Feature.create({ id, digest, origin }, control);
            this.#features.set(id, feature);
            this.#targets.set(digest, feature);
        }
        // Links in the frame already share one key on all pages. Its buttons share their target.
        const place = sha256(action.href === undefined && target !== key ? target : key);
        if (!this.#discoveries.has(place))
            this.#discoveries.set(place, {
                id: discoveryId(this.#discoveries.size),
                name: action.name || feature.name,
                context,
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
    /** The feature an attempt can refer to. A shape that is only a candidate is none yet. */
    listedId(stateId: string, actionId: string): string | null {
        const id = this.featureId(stateId, actionId);
        return id !== null && this.#require(id).presumed(this.#confirmed) ? null : id;
    }
    // The attempts before the confirmation of a shape were made without its feature.
    #belongs({ featureId }: Attempt, id: string | null): boolean {
        return featureId === id || (featureId === null && id !== null && this.#require(id).drawn);
    }

    #target(attempt: Attempt, edge: Transition, before: UIState, after: UIState): Feature | null {
        const id = this.featureId(before.id, attempt.actionId);
        if (
            !this.#belongs(attempt, id) ||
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
        const content = [attempt, edge, before.evidenceIds, after.evidenceIds];
        const digest = sha256(JSON.stringify(content));
        const prior = this.#attempts.get(attempt.id);
        if (prior === digest) return;
        if (prior !== undefined) throw new Error('Conflicting attempt');
        this.#attempts.set(attempt.id, digest);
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

    /** A confirmed shape stays a feature, because later attempts refer to it. */
    confirmDrawn(actionIds: readonly string[]): void {
        this.#confirmed = new Set([...this.#confirmed, ...actionIds]);
    }

    snapshot(): Graph {
        const withRoles = this.#roles.size > 0;
        const shown = [...this.#features.values()].filter(
            (item) => !item.presumed(this.#confirmed)
        );
        const ids = new Set(shown.map((item) => item.id));
        return {
            features: shown.map((item) => item.snapshot(withRoles)),
            relations: this.#relations
                .snapshot()
                .filter(({ from, to }) => ids.has(from) && ids.has(to)),
            discoveries: [...this.#discoveries.values()]
                .filter(({ featureId }) => ids.has(featureId))
                .map((discovery) => ({ ...discovery })),
        };
    }
}
