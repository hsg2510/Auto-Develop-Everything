import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
    observationSchema,
    type ActionSpec,
    type Evidence,
    type Observation,
    type ReportView,
    type UIState,
} from '@ade/contracts';
import type { Replay } from './oracle.js';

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
export type Observations = ReadonlyMap<string, Observation>;
export interface VerifiedEvidence {
    readonly valid: ReadonlySet<string>;
    readonly snapshots: Observations;
}
async function inspect(dir: string, evidence: Evidence): Promise<Observation | boolean> {
    if (!evidence.masked || evidence.missing === true) return false;
    const types = evidence.kind === 'screenshot' ? ['webp', 'png'] : ['json'];
    if (!types.some((type) => evidence.path === `evidence/${evidence.sha256}.${type}`))
        return false;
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
/** Reads every referenced file again. The report's own claims about its evidence do not count. */
export async function verifyEvidence(view: ReportView, dir: string): Promise<VerifiedEvidence> {
    const valid = new Set<string>();
    const snapshots = new Map<string, Observation>();
    for (const item of view.evidence) {
        if (item.runId !== view.runId || item.serviceId !== view.serviceId) continue;
        const result = await inspect(dir, item);
        if (result !== false) valid.add(item.id);
        if (typeof result !== 'boolean') snapshots.set(item.id, result);
    }
    return { valid, snapshots };
}
export function coverage(view: ReportView, { valid, snapshots }: VerifiedEvidence): Measurement {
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

/** The first screen of a single-role run. */
export function entryOf(view: ReportView): readonly UIState[] {
    return view.states.filter((item) => item.path.length === 0).slice(0, 1);
}
/** Follows recorded transitions from the given screens. */
export function reachable(
    view: ReportView,
    state: UIState,
    entries: readonly UIState[] = entryOf(view)
): boolean {
    if (entries.length === 0) return false;
    let ids = new Set(entries.map((entry) => entry.id));
    for (const action of state.path) {
        const edges = view.transitions.filter((e) => e.actionId === action && ids.has(e.from));
        ids = new Set(edges.map((e) => e.to));
    }
    return ids.has(state.id);
}

/** Use an observed path. If a required branch was never reached, it stays in the denominator. */
export function recordedPath(
    view: ReportView,
    flow: Replay,
    candidates: readonly UIState[] = view.states,
    entries: readonly UIState[] = entryOf(view)
): readonly ActionSpec[] | undefined {
    const actions = new Map(
        view.states.flatMap((state) => state.observation.actions.map((a) => [a.id, a] as const))
    );
    const states = candidates.filter((state) =>
        state.observation.actions.some((a) => a.name === flow.target && !a.disabled)
    );
    for (const state of states.toSorted((a, b) => a.path.length - b.path.length)) {
        if (!reachable(view, state, entries)) continue;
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
