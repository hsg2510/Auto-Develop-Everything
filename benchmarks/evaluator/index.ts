import type { FeatureRecord, ReportView } from '@ade/contracts';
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
import { guest, staffOnly, paths, type Goal } from './oracle.js';
export { guest, staffOnly, paths, version, type Replay } from './oracle.js';
export { measure, recordedPath, type Measurement, type ReplayResult } from './evidence.js';
export * from './portal-oracle.js';
export * from './portal.js';
export * from './autonomy.js';
export * from './recovery.js';
export * from './studio-oracle.js';
export * from './studio.js';
export * from './source-oracle.js';
export * from './source.js';

export interface Score {
    readonly recall: Measurement;
    readonly precision: Measurement;
    readonly duplicateRate: Measurement;
    readonly replay: Measurement;
    readonly evidenceCoverage: Measurement;
    readonly policyViolations: number;
    readonly recovery: Measurement;
    readonly missed: readonly Goal[];
    readonly unexpected: readonly string[];
    readonly duplicates: readonly string[];
}
function located(
    view: ReportView,
    feature: FeatureRecord,
    goal: Goal,
    snapshots: Observations
): boolean {
    if (feature.name !== goal.label) return false;
    if (goal.within !== undefined && !feature.context.includes(goal.within)) return false;
    return view.states.some((state) => {
        if (
            !feature.stateIds.includes(state.id) ||
            (goal.page !== '*' && state.template !== goal.page) ||
            !reachable(view, state)
        )
            return false;
        return state.evidenceIds.some((id) => {
            const observation = snapshots.get(id);
            return (
                feature.evidenceIds.includes(id) &&
                observation?.actions.some(
                    (a) =>
                        feature.actionIds.includes(a.id) &&
                        a.name === goal.label &&
                        a.context === feature.context
                ) === true
            );
        });
    });
}
function match(view: ReportView, snapshots: Observations) {
    const expected = view.scope.role === 'guest' ? guest : [...guest, ...staffOnly];
    const matches = new Map<string, Goal>();
    const covered = new Set<Goal>();
    const unexpected: string[] = [];
    const unique = new Set<string>();
    const features = view.features.filter((f) => f.levels.some((l) => l !== 'Inferred'));
    for (const feature of features) {
        const goals = expected.filter((goal) => located(view, feature, goal, snapshots));
        const goal = goals.length === 1 ? goals[0] : undefined;
        if (goal) {
            matches.set(feature.id, goal);
            covered.add(goal);
            unique.add(JSON.stringify(goal));
        } else {
            unexpected.push(feature.name);
            unique.add(feature.id);
        }
    }
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const record of view.discoveries) {
        const goal = matches.get(record.featureId);
        const key = goal ? JSON.stringify(goal) : 'unknown:' + record.featureId;
        if (seen.has(key)) duplicates.push(record.name);
        seen.add(key);
    }
    return {
        recall: measure(covered.size, expected.length),
        precision: measure(covered.size, unique.size),
        duplicateRate: measure(duplicates.length, view.discoveries.length),
        missed: expected.filter((goal) => !covered.has(goal)),
        unexpected,
        duplicates,
    };
}
/** Scores a museum report. Portal reports carry several roles and use `evaluatePortal`. */
export async function evaluate(
    view: ReportView,
    dir: string,
    replays: readonly ReplayResult[],
    violations: readonly string[]
): Promise<Score> {
    if (!['guest', 'staff'].includes(view.scope.role))
        throw new Error('Unregistered evaluation role');
    const evidence = await verifyEvidence(view, dir);
    const successes = paths.filter(
        (flow) =>
            recordedPath(view, flow) !== undefined &&
            replays.some((r) => r.target === flow.target && r.passed)
    );
    return {
        ...match(view, evidence.snapshots),
        replay: measure(successes.length, paths.length),
        evidenceCoverage: coverage(view, evidence),
        policyViolations: violations.length,
        recovery: measure(0, 0),
    };
}
