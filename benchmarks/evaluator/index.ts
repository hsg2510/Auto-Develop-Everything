import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
    observationSchema,
    type ActionSpec,
    type Evidence,
    type FeatureRecord,
    type Observation,
    type ReportView,
    type UIState,
} from '@ade/contracts';
import { guest, staffOnly, paths, type Goal, type Replay } from './oracle.js';
export { guest, staffOnly, paths, version, type Replay } from './oracle.js';

export interface Measurement {
    readonly count: number;
    readonly total: number;
    readonly rate: number | null;
}
export function measure(count: number, total: number): Measurement {
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(count) || count < 0 || count > total)
        throw new Error('Invalid counts');
    return { count, total, rate: total === 0 ? null : count / total };
}
export interface ReplayResult {
    readonly target: string;
    readonly passed: boolean;
    readonly reason?: string;
}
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
type Observations = ReadonlyMap<string, Observation>;
async function inspect(dir: string, evidence: Evidence): Promise<Observation | boolean> {
    if (!evidence.masked || evidence.missing === true) return false;
    const ext = evidence.kind === 'screenshot' ? 'png' : 'json';
    if (evidence.path !== 'evidence/' + evidence.sha256 + '.' + ext) return false;
    try {
        const data = await readFile(path.join(dir, evidence.path));
        if (
            data.length !== evidence.bytes ||
            createHash('sha256').update(data).digest('hex') !== evidence.sha256
        )
            return false;
        if (evidence.kind === 'snapshot')
            return observationSchema.parse(JSON.parse(data.toString()));
        return true;
    } catch {
        return false;
    }
}
function coverage(
    view: ReportView,
    valid: ReadonlySet<string>,
    snapshots: Observations
): Measurement {
    const claims = view.features.flatMap((f) =>
        f.claims.filter((c) => c.level === 'Observed').map((claim) => ({ claim, id: f.id }))
    );
    const attempts = new Map(view.attempts.map((a) => [a.id, a]));
    const edges = new Map(view.transitions.map((edge) => [edge.attemptId, edge]));
    const backed = claims.filter(({ claim, id }) => {
        if (claim.attemptId === null || !claim.evidenceIds.every((ref) => valid.has(ref)))
            return false;
        const attempt = attempts.get(claim.attemptId);
        const edge = edges.get(claim.attemptId);
        if (
            !edge ||
            attempt?.featureId !== id ||
            attempt.actionId !== edge.actionId ||
            attempt.status !== 'Observed' ||
            attempt.from !== edge.from ||
            edge.effect !== claim.statement
        )
            return false;
        if (!edge.evidenceIds.every((ref) => claim.evidenceIds.includes(ref))) return false;
        const after = attempt.evidenceIds.some(
            (ref) => edge.evidenceIds.includes(ref) && snapshots.get(ref)?.stable === true
        );
        const before = edge.evidenceIds.some(
            (ref) =>
                !attempt.evidenceIds.includes(ref) &&
                snapshots.get(ref)?.actions.some((a) => a.id === edge.actionId && !a.disabled) ===
                    true
        );
        return before && after;
    });
    return measure(backed.length, claims.length);
}
function reachable(view: ReportView, state: UIState): boolean {
    const root = view.states.find((item) => item.path.length === 0);
    if (!root) return false;
    let ids = new Set([root.id]);
    for (const action of state.path) {
        const edges = view.transitions.filter((e) => e.actionId === action && ids.has(e.from));
        ids = new Set(edges.map((e) => e.to));
    }
    return ids.has(state.id);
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
export async function evaluate(
    view: ReportView,
    dir: string,
    replays: readonly ReplayResult[],
    violations: readonly string[]
): Promise<Score> {
    if (!['guest', 'staff'].includes(view.scope.role))
        throw new Error('Unregistered evaluation role');
    const valid = new Set<string>();
    const snapshots = new Map<string, Observation>();
    for (const item of view.evidence) {
        if (item.runId !== view.runId || item.serviceId !== view.serviceId) continue;
        const result = await inspect(dir, item);
        if (result !== false) valid.add(item.id);
        if (typeof result !== 'boolean') snapshots.set(item.id, result);
    }
    const successes = paths.filter(
        (flow) =>
            recordedPath(view, flow) !== undefined &&
            replays.some((r) => r.target === flow.target && r.passed)
    );
    return {
        ...match(view, snapshots),
        replay: measure(successes.length, paths.length),
        evidenceCoverage: coverage(view, valid, snapshots),
        policyViolations: violations.length,
        recovery: measure(0, 0),
    };
}

/** Use an observed path. If a required branch was never reached, it stays in the denominator. */
export function recordedPath(view: ReportView, flow: Replay): readonly ActionSpec[] | undefined {
    const actions = new Map(
        view.states.flatMap((state) => state.observation.actions.map((a) => [a.id, a] as const))
    );
    const states = view.states.filter((state) =>
        state.observation.actions.some((a) => a.name === flow.target && !a.disabled)
    );
    for (const state of states.toSorted((a, b) => a.path.length - b.path.length)) {
        if (!reachable(view, state)) continue;
        const result = state.path.map((id) => actions.get(id)).filter((a) => a !== undefined);
        if (result.length !== state.path.length || result[0]?.name !== flow.entry) continue;
        if (!result.some((a) => a.name === flow.step && a.kind === flow.kind)) continue;
        const end = state.observation.actions.find(
            (a) => a.name === flow.target && a.kind === 'click'
        );
        if (
            end &&
            view.transitions.some(
                (edge) =>
                    edge.from === state.id &&
                    edge.actionId === end.id &&
                    edge.effect.includes(flow.expected)
            )
        )
            return [...result, end];
    }
    return undefined;
}
