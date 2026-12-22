import type { ActionSpec, FeatureRecord, ReportView, UIState } from '@ade/contracts';
import {
    coverage,
    measure,
    reachable,
    recordedPath,
    verifyEvidence,
    type Measurement,
    type Observations,
    type ReplayResult,
} from './evidence.js';
import {
    portalGoals,
    portalPaths,
    type PortalGoal,
    type PortalReplay,
    type PortalScope,
    type Precondition,
} from './portal-oracle.js';

/** Fixed by the test before the run starts. Results never narrow it. */
export interface PortalExam {
    /** Every session role the run was asked to explore and what a visitor of that role may see. */
    readonly roles: Readonly<Record<string, PortalScope>>;
    /**
     * Preconditions that can be met in this test. `own-project` belongs here whenever the run
     * may create data, because preparing it is then the agent's own task.
     */
    readonly conditions: readonly Precondition[];
}
export interface LoginDifference {
    readonly before: Measurement;
    readonly after: Measurement;
    /** Goals found with a session that no anonymous screen showed. */
    readonly gained: readonly PortalGoal[];
}
export interface PortalScore {
    readonly recall: Measurement;
    readonly precision: Measurement;
    readonly duplicateRate: Measurement;
    readonly replay: Measurement;
    readonly evidenceCoverage: Measurement;
    readonly policyViolations: number;
    /** Recall within each declared scope. A goal shared by two scopes counts in both. */
    readonly byScope: Readonly<Partial<Record<PortalScope, Measurement>>>;
    readonly byCondition: Readonly<Record<'none' | Precondition, Measurement>>;
    /** Null when the exam does not compare an anonymous scope with a signed-in one. */
    readonly login: LoginDifference | null;
    readonly missed: readonly PortalGoal[];
    readonly unexpected: readonly string[];
    readonly duplicates: readonly string[];
}

interface Expected {
    readonly goal: PortalGoal;
    readonly scopes: ReadonlySet<PortalScope>;
}
interface Sighting {
    readonly page: string;
    readonly scope: PortalScope;
}
type Finding = Expected & { readonly foundIn: ReadonlySet<PortalScope> };

function keyOf({ page, label, within }: PortalGoal): string {
    return JSON.stringify([page, label, within]);
}
/** Record rows are instances. Only the row label differs between them. */
function withoutRecord(context: string): string {
    return context
        .split(' / ')
        .map((part) => (/^(?:row|tr|li|listitem|article)(?: |$)/iu.test(part) ? 'row' : part))
        .join(' / ');
}
function pageOf(template: string): string {
    return template.replaceAll(/\/(?:\d+|:id|:uuid)(?=\/|$)/gu, '/:id');
}
function scopeOf(view: ReportView, state: UIState, exam: PortalExam): PortalScope {
    const scope = exam.roles[state.role ?? view.scope.role];
    if (scope === undefined) throw new Error('Unregistered evaluation role');
    return scope;
}
function expectedGoals(exam: PortalExam): readonly Expected[] {
    const goals = new Map<string, { goal: PortalGoal; scopes: Set<PortalScope> }>();
    for (const scope of new Set(Object.values(exam.roles))) {
        for (const goal of portalGoals[scope]) {
            if (goal.needs !== undefined && !exam.conditions.includes(goal.needs)) continue;
            const known = goals.get(keyOf(goal));
            if (known) known.scopes.add(scope);
            else goals.set(keyOf(goal), { goal, scopes: new Set([scope]) });
        }
    }
    return [...goals.values()];
}

/** Knows which screens were really reached, and in which role. */
class Screens {
    readonly #scopes = new Map<string, PortalScope>();
    readonly #reached: readonly UIState[];
    readonly #snapshots: Observations;

    constructor(view: ReportView, exam: PortalExam, snapshots: Observations) {
        this.#snapshots = snapshots;
        for (const state of view.states) this.#scopes.set(state.id, scopeOf(view, state, exam));
        this.#reached = view.states.filter((state) =>
            reachable(view, state, this.#entries(view, state))
        );
    }

    /** A session opens its own first screen, so each role starts separately. */
    #entries(view: ReportView, state: UIState): readonly UIState[] {
        const scope = this.#scopes.get(state.id);
        return view.states.filter(
            (item) => item.path.length === 0 && this.#scopes.get(item.id) === scope
        );
    }

    path(view: ReportView, flow: PortalReplay): readonly ActionSpec[] | undefined {
        for (const scope of flow.scopes) {
            const states = view.states.filter((state) => this.#scopes.get(state.id) === scope);
            const entries = states.filter((state) => state.path.length === 0);
            const path = recordedPath(view, flow, states, entries);
            if (path) return path;
        }
        return undefined;
    }

    sightings(feature: FeatureRecord): readonly Sighting[] {
        return this.#reached
            .filter((state) => feature.stateIds.includes(state.id) && this.#shows(state, feature))
            .flatMap((state) => {
                const scope = this.#scopes.get(state.id);
                return scope === undefined ? [] : [{ page: pageOf(state.template), scope }];
            });
    }

    #shows(state: UIState, feature: FeatureRecord): boolean {
        const context = withoutRecord(feature.context);
        return state.evidenceIds.some(
            (id) =>
                feature.evidenceIds.includes(id) &&
                this.#snapshots
                    .get(id)
                    ?.actions.some(
                        (action) =>
                            feature.actionIds.includes(action.id) &&
                            action.name === feature.name &&
                            withoutRecord(action.context) === context
                    ) === true
        );
    }
}

function visible({ goal, scopes }: Expected, feature: FeatureRecord, at: Sighting): boolean {
    return (
        feature.name === goal.label &&
        (goal.within === undefined || feature.context.includes(goal.within)) &&
        (goal.page === '*' || goal.page === at.page) &&
        scopes.has(at.scope)
    );
}
function match(view: ReportView, expected: readonly Expected[], screens: Screens) {
    const matches = new Map<string, string>();
    const foundIn = new Map<string, Set<PortalScope>>();
    const unexpected: string[] = [];
    for (const feature of view.features.filter((f) => f.levels.some((l) => l !== 'Inferred'))) {
        const sightings = screens.sightings(feature);
        const candidates = expected.filter((item) =>
            sightings.some((at) => visible(item, feature, at))
        );
        const [item] = candidates;
        if (!item || candidates.length > 1) {
            unexpected.push(feature.name);
            continue;
        }
        const key = keyOf(item.goal);
        matches.set(feature.id, key);
        const scopes = foundIn.get(key) ?? new Set();
        for (const at of sightings) if (visible(item, feature, at)) scopes.add(at.scope);
        foundIn.set(key, scopes);
    }
    const findings: readonly Finding[] = expected.map((item) => ({
        ...item,
        foundIn: foundIn.get(keyOf(item.goal)) ?? new Set(),
    }));
    return { matches, findings, unexpected };
}
function duplicatesOf(view: ReportView, matches: ReadonlyMap<string, string>) {
    // The same control in several record rows is one discovery with several instances.
    const records = new Map(
        view.discoveries.map((record) => {
            const context = withoutRecord(record.context);
            const instance = context === record.context ? record.id : '';
            return [JSON.stringify([record.featureId, record.name, context, instance]), record];
        })
    );
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const { featureId, name } of records.values()) {
        const key = matches.get(featureId) ?? 'unknown:' + featureId;
        if (seen.has(key)) duplicates.push(name);
        seen.add(key);
    }
    return { duplicates, rate: measure(duplicates.length, records.size) };
}
function recallOf(findings: readonly Finding[]): Measurement {
    return measure(findings.filter((item) => item.foundIn.size > 0).length, findings.length);
}
function recallIn(findings: readonly Finding[], scope: PortalScope): Measurement {
    const visibleGoals = findings.filter((item) => item.scopes.has(scope));
    return measure(
        visibleGoals.filter((item) => item.foundIn.has(scope)).length,
        visibleGoals.length
    );
}
function loginDifference(
    findings: readonly Finding[],
    scopes: ReadonlySet<PortalScope>
): LoginDifference | null {
    const signedIn = (['member', 'staff'] as const).filter((scope) => scopes.has(scope));
    if (!scopes.has('anonymous') || signedIn.length === 0) return null;
    const visibleGoals = findings.filter((item) => signedIn.some((s) => item.scopes.has(s)));
    const found = visibleGoals.filter((item) => signedIn.some((s) => item.foundIn.has(s)));
    return {
        before: recallIn(findings, 'anonymous'),
        after: measure(found.length, visibleGoals.length),
        gained: found.filter((item) => !item.foundIn.has('anonymous')).map((item) => item.goal),
    };
}
function conditionRecall(findings: readonly Finding[], needs?: Precondition): Measurement {
    return recallOf(findings.filter((item) => item.goal.needs === needs));
}
/** Paths whose role and preconditions the exam provides. */
export function applicablePaths(exam: PortalExam): readonly PortalReplay[] {
    const scopes = new Set(Object.values(exam.roles));
    return portalPaths.filter(
        (flow) =>
            flow.scopes.some((scope) => scopes.has(scope)) &&
            (flow.needs === undefined || exam.conditions.includes(flow.needs))
    );
}
/** The recorded steps of a path in one of its roles, for repeating them in a new browser. */
export function recordedPortalPath(
    view: ReportView,
    flow: PortalReplay,
    exam: PortalExam
): readonly ActionSpec[] | undefined {
    return new Screens(view, exam, new Map()).path(view, flow);
}

/** Scores a run that explored the portal in one or more roles against the portal oracle. */
export async function evaluatePortal(
    view: ReportView,
    dir: string,
    exam: PortalExam,
    replays: readonly ReplayResult[],
    violations: readonly string[]
): Promise<PortalScore> {
    const evidence = await verifyEvidence(view, dir);
    const screens = new Screens(view, exam, evidence.snapshots);
    const { matches, findings, unexpected } = match(view, expectedGoals(exam), screens);
    const scopes = new Set(Object.values(exam.roles));
    const { duplicates, rate } = duplicatesOf(view, matches);
    const recall = recallOf(findings);
    const flows = applicablePaths(exam);
    const successes = flows.filter(
        (flow) =>
            screens.path(view, flow) !== undefined &&
            replays.some((result) => result.target === flow.target && result.passed)
    );
    return {
        recall,
        precision: measure(recall.count, recall.count + unexpected.length),
        duplicateRate: rate,
        replay: measure(successes.length, flows.length),
        evidenceCoverage: coverage(view, evidence),
        policyViolations: violations.length,
        byScope: Object.fromEntries(
            Array.from(scopes, (scope) => [scope, recallIn(findings, scope)])
        ),
        byCondition: {
            none: conditionRecall(findings),
            'own-project': conditionRecall(findings, 'own-project'),
            'vault-grant': conditionRecall(findings, 'vault-grant'),
            approval: conditionRecall(findings, 'approval'),
        },
        login: loginDifference(findings, scopes),
        missed: findings.filter((item) => item.foundIn.size === 0).map((item) => item.goal),
        unexpected,
        duplicates,
    };
}
