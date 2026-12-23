import type {
    AutonomyView,
    Condition,
    Insight,
    Location,
    ReportView,
    SourceView,
} from '@ade/contracts';

type Known = ReadonlySet<string>;
type Identified = Readonly<{ id: string }>;

function requireKnown(known: Known, ids: readonly (string | null)[], subject: string): void {
    if (ids.some((id) => id !== null && !known.has(id)))
        throw new Error('Missing ' + subject + ' reference');
}
function requireUnique(records: readonly Identified[], subject: string): Known {
    const ids = new Set(records.map((record) => record.id));
    if (ids.size !== records.length) throw new Error('Duplicate ' + subject + ' ID');
    return ids;
}

function checkScope(view: ReportView): void {
    const { serviceId, runId, run, revision } = view;
    if (
        run.runId !== runId ||
        run.serviceId !== serviceId ||
        view.scope.serviceId !== serviceId ||
        run.seq !== revision
    )
        throw new Error('Inconsistent report revision');
    if ((view.schemaVersion === 2) !== (view.autonomy !== undefined))
        throw new Error('Report version does not match its contents');
}
function checkArtifacts(view: ReportView): Known {
    const { serviceId, runId } = view;
    const ids = new Set<string>();
    for (const item of view.evidence) {
        if (
            item.serviceId !== serviceId ||
            item.runId !== runId ||
            !item.masked ||
            ids.has(item.id)
        )
            throw new Error('Invalid evidence scope');
        // Earlier versions stored captures as PNG.
        const types = item.kind === 'screenshot' ? ['webp', 'png'] : ['json'];
        if (!types.some((type) => item.path === 'evidence/' + item.sha256 + '.' + type))
            throw new Error('Unsafe evidence link');
        ids.add(item.id);
    }
    return ids;
}
function checkEvidence(view: ReportView, evidence: Known): void {
    const { features, states, attempts, transitions, autonomy } = view;
    const cited = [
        ...features,
        ...features.flatMap((f) => f.claims),
        ...states,
        ...attempts,
        ...transitions,
        ...(autonomy?.requirements ?? []),
        ...(autonomy?.resources ?? []),
        ...(autonomy?.experiments ?? []),
        ...(autonomy?.hypotheses ?? []),
    ];
    for (const entry of cited) requireKnown(evidence, entry.evidenceIds, 'evidence');
    for (const { picture, observation } of states) {
        if (!picture) continue;
        requireKnown(evidence, [picture.evidenceId], 'evidence');
        const controls = new Set(observation.actions.map(({ id }) => id));
        const places = picture.spots.map(({ actionId }) => actionId);
        requireKnown(controls, places, 'control');
    }
}

function conditionLocations(condition: Condition): readonly Location[] {
    if (condition.type === 'marker') return condition.locations;
    return 'location' in condition ? [condition.location] : [];
}
function checkStates(view: ReportView, autonomy: AutonomyView): void {
    const { interventions, requirements, resources, experiments, plans, hypotheses } = autonomy;
    const locations = [
        ...resources.map((r) => r.location),
        ...interventions.flatMap((r) => conditionLocations(r.condition)),
    ];
    const cited = [
        ...[...requirements, ...experiments, ...hypotheses].map((record) => record.stateId),
        ...interventions.flatMap((r) => r.affected.map((entry) => entry.stateId)),
        ...plans.flatMap((plan) => plan.steps.map((step) => step.stateId)),
        ...locations.map((location) => location.stateId),
        ...locations.flatMap(({ path }) => path.flatMap((step) => [step.from, step.to])),
    ];
    requireKnown(new Set(view.states.map((s) => s.id)), cited, 'state');
}
function checkAttempts(view: ReportView, autonomy: AutonomyView): void {
    const { interventions, resources, experiments, recoveries, unresolvedWrites } = autonomy;
    const cited = [
        ...unresolvedWrites,
        ...experiments.map((e) => e.attemptId),
        ...resources.flatMap((r) => [r.attemptId, ...r.cleanup.attemptIds]),
        ...recoveries.flatMap((r) => r.reconciled.map((entry) => entry.attemptId)),
        ...interventions.flatMap((r) =>
            r.condition.type === 'marker' ? [r.condition.attemptId] : []
        ),
    ];
    requireKnown(new Set(view.attempts.map((a) => a.id)), cited, 'attempt');
}
function checkAutonomy(view: ReportView, autonomy: AutonomyView): void {
    const { interventions, requirements, resources, plans } = autonomy;
    for (const record of [...interventions, ...resources])
        if (record.serviceId !== view.serviceId || record.runId !== view.runId)
            throw new Error('Invalid record scope');
    if ((view.run.lifecycle?.status ?? autonomy.status) !== autonomy.status)
        throw new Error('Inconsistent run status');
    checkStates(view, autonomy);
    checkAttempts(view, autonomy);
    requireUnique(plans, 'plan');
    const requests = requireUnique(interventions, 'intervention');
    const needs = requireUnique(requirements, 'requirement');
    const owned = requireUnique(resources, 'resource');
    const uses = requirements.map((r) => r.resourceId);
    requireKnown(owned, [...uses, ...resources.flatMap((r) => r.dependsOn)], 'resource');
    const waits = requirements.map((r) => r.requestId);
    requireKnown(requests, waits, 'intervention');
    const premises = plans.flatMap((plan) => plan.requires);
    requireKnown(needs, premises, 'requirement');
}

function checkInsight(view: ReportView, insight: Insight): void {
    const { visuals, live, conditions, entities, designs, routes } = insight;
    const trials = conditions.flatMap((rule) => rule.trials);
    for (const { factors, trials: own } of conditions) {
        const varied = own.flatMap(({ without }) => without ?? []);
        requireKnown(new Set(factors.map(({ actionId }) => actionId)), varied, 'factor');
    }
    const rules = entities.flatMap(({ fields }) => fields.flatMap((field) => field.rules));
    const evidence = new Set(view.evidence.map(({ id }) => id));
    for (const { evidenceIds } of [...visuals, ...trials, ...entities, ...rules])
        requireKnown(evidence, evidenceIds, 'evidence');
    const attempts = new Set(view.attempts.map(({ id }) => id));
    for (const { attemptIds } of [...visuals, ...trials])
        requireKnown(attempts, attemptIds, 'attempt');
    const states = [
        ...visuals.map(({ stateId }) => stateId),
        ...[...live, ...trials, ...designs].flatMap(({ stateIds }) => stateIds),
        ...routes.flatMap(({ steps }) => steps.map(({ stateId }) => stateId)),
    ];
    requireKnown(new Set(view.states.map(({ id }) => id)), states, 'state');
    const features = [
        ...[...visuals, ...conditions, ...routes].map(({ featureId }) => featureId),
        ...entities.flatMap(({ operations }) => operations.map(({ featureId }) => featureId)),
    ];
    requireKnown(new Set(view.features.map(({ id }) => id)), features, 'feature');
}

function checkSource(view: ReportView, source: SourceView): void {
    const { catalog, links, candidates, conflicts, premises, unmatched, evidenceId } = source;
    // The analysis has to be stored with this run, and only what is stored may be cited.
    const own = view.evidence.filter(({ kind }) => kind === 'source');
    requireKnown(new Set(own.map(({ id }) => id)), [evidenceId], 'source');
    const facts = requireUnique(catalog.facts, 'fact');
    const cited = [...links, ...candidates, ...conflicts, ...premises];
    requireKnown(
        facts,
        [...cited.map(({ factId }) => factId), ...links.map(({ via }) => via)],
        'fact'
    );
    requireUnique([...conflicts, ...premises], 'finding');
    const features = [...links, ...conflicts, ...premises].map(({ featureId }) => featureId);
    const known = new Set(view.features.map(({ id }) => id));
    requireKnown(known, [...features, ...unmatched], 'feature');
    const states = conflicts.flatMap(({ stateIds }) => stateIds);
    requireKnown(new Set(view.states.map(({ id }) => id)), states, 'state');
    const evidence = conflicts.flatMap(({ evidenceIds }) => evidenceIds);
    requireKnown(new Set(view.evidence.map(({ id }) => id)), evidence, 'evidence');
    const rules = new Set((view.insight?.conditions ?? []).map(({ id }) => id));
    requireKnown(
        rules,
        premises.map(({ conditionId }) => conditionId),
        'condition'
    );
    // A page that nobody links to is named, but it must not count as part of the service.
    if (candidates.some(({ factId }) => links.some((link) => link.factId === factId)))
        throw new Error('A candidate was observed');
}

/** Rejects a view whose parts come from different runs or point to absent records. */
export function validateReport(view: ReportView): void {
    checkScope(view);
    checkEvidence(view, checkArtifacts(view));
    if (view.autonomy) checkAutonomy(view, view.autonomy);
    if (view.insight) checkInsight(view, view.insight);
    if (view.source) checkSource(view, view.source);
}
