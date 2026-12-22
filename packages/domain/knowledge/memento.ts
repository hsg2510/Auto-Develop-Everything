import {
    attemptSchema,
    evidenceSchema,
    featureSchema,
    id,
    ids,
    n,
    pendingSchema,
    proposalSchema,
    reportSchema,
    text,
    transitionSchema,
    type FeatureRecord,
    type FeatureRelation,
    type Proposal,
    type ReportView,
    type Transition,
} from '@ade/contracts';
import { framed, frameTarget, sha256 } from './identity.js';

type Discovery = ReportView['discoveries'][number];

/** Private state of a feature. Derived report fields are left out. */
export interface FeatureMemento extends Pick<
    FeatureRecord,
    | 'id'
    | 'name'
    | 'description'
    | 'category'
    | 'context'
    | 'aliases'
    | 'actionIds'
    | 'stateIds'
    | 'preconditions'
    | 'inputs'
    | 'constraints'
    | 'observedEffects'
    | 'sideEffects'
    | 'evidenceIds'
    | 'claims'
    | 'paths'
    | 'checks'
> {
    /** Hash of what the feature stands for. Equal controls elsewhere belong to it as well. */
    readonly digest: string;
    /** Full hash of the first control. The feature ID is its beginning. */
    readonly origin: string;
    readonly roles: readonly string[];
    readonly preparatoryIds: readonly string[];
    /** Active hypotheses with the claim that carries each of them. */
    readonly proposals: readonly (Proposal & { readonly claimId: string })[];
    readonly observations: readonly Pick<Transition, 'attemptId' | 'evidenceIds'>[];
    /** Outcomes seen before, which a later independent replay can reproduce. */
    readonly outcomes: readonly Pick<Transition, 'from' | 'to' | 'actionId' | 'effect'>[];
}
export interface FeatureMapMemento {
    readonly version: number;
    readonly namespace: string;
    readonly runId: string | null;
    /** Roles named by observed states. Empty for a run in a single role. */
    readonly roles: readonly string[];
    readonly features: readonly FeatureMemento[];
    readonly discoveries: readonly (Discovery & { readonly digest: string })[];
    readonly bindings: readonly {
        readonly stateId: string;
        readonly actions: readonly { readonly actionId: string; readonly featureId: string }[];
    }[];
    readonly attempts: readonly { readonly id: string; readonly digest: string }[];
    readonly relations: readonly FeatureRelation[];
}

// Derived from the shared contracts, so both reject the same malformed values.
const digest = evidenceSchema.unwrap().shape.sha256;
const edge = transitionSchema.unwrap();
const report = reportSchema.unwrap();
const pending = pendingSchema.unwrap();
const featureMemento = featureSchema
    .unwrap()
    .omit({ levels: true, confidence: true, verdict: true, expectedEffects: true })
    .extend({
        digest,
        origin: digest,
        roles: ids,
        preparatoryIds: ids,
        proposals: proposalSchema.extend({ claimId: id }).array(),
        observations: edge.pick({ attemptId: true, evidenceIds: true }).array(),
        outcomes: edge.pick({ from: true, to: true, actionId: true, effect: true }).array(),
    });
const binding = pending.pick({ actionId: true }).extend({ featureId: id });
const mapMemento = report.pick({ relations: true }).extend({
    version: n,
    namespace: text,
    runId: id.nullable(),
    roles: ids,
    features: featureMemento.array(),
    discoveries: report.shape.discoveries.unwrap().element.extend({ digest }).array(),
    bindings: pending.pick({ stateId: true }).extend({ actions: binding.array() }).array(),
    attempts: attemptSchema.unwrap().pick({ id: true }).extend({ digest }).array(),
});

function check(condition: boolean, subject: string): void {
    if (!condition) throw new Error('Inconsistent feature map: ' + subject);
}
function distinct(values: readonly string[]): boolean {
    return new Set(values).size === values.length;
}

export function featureIdOf(identity: string): string {
    return 'f_' + identity.slice(0, 24);
}

function checkFeature(feature: FeatureMemento, attempts: ReadonlySet<string>): void {
    const { claims, checks, observations, proposals } = feature;
    const observed = new Set(observations.map((o) => o.attemptId));
    const active = claims.filter((c) => c.level === 'Inferred' && c.retracted === undefined);
    check(feature.id === featureIdOf(feature.origin), 'identity');
    check(claims[0]?.level === 'Discovered', 'origin');
    check(
        observed.size === observations.length && [...observed].every((item) => attempts.has(item)),
        'observations'
    );
    check(
        checks.every((c) => observed.has(c.attemptId)),
        'verification'
    );
    check(
        distinct(proposals.map((p) => p.claimId)) &&
            proposals.length === active.length &&
            proposals.every((p) => active.some((c) => c.id === p.claimId)),
        'hypotheses'
    );
    check(
        feature.preparatoryIds.every((item) => feature.actionIds.includes(item)),
        'form inputs'
    );
}

/** Rejects a value whose parts contradict each other, even if each part is well formed. */
export function parseMemento(value: unknown): FeatureMapMemento {
    const saved = mapMemento.parse(value);
    const { features, discoveries, bindings, attempts, runId } = saved;
    check(saved.version === 1, 'version');
    const known = new Set(features.map((f) => f.id));
    const attemptIds = new Set(attempts.map((a) => a.id));
    check(known.size === features.length && attemptIds.size === attempts.length, 'duplicates');
    check(distinct(features.map((f) => f.digest)), 'targets');
    check(distinct(discoveries.map((d) => d.digest)), 'discoveries');
    check(
        discoveries.every((d, index) => d.id === discoveryId(index) && known.has(d.featureId)),
        'discoveries'
    );
    check(
        distinct(bindings.map((b) => b.stateId)) &&
            bindings.every(({ actions }) => actions.every((a) => known.has(a.featureId))),
        'bindings'
    );
    check((runId === null) === (bindings.length === 0), 'run');
    for (const feature of features) {
        checkFeature(feature, attemptIds);
        // Only a control of the page frame stands for more than its own first place.
        const shared = sha256(saved.namespace, frameTarget(feature.description));
        const target = framed(feature.context) ? shared : feature.origin;
        check([feature.origin, target].includes(feature.digest), 'target');
    }
    return saved;
}

export function discoveryId(index: number): string {
    return 'd' + String(index + 1);
}
