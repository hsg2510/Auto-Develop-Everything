import type { Attempt, InterventionRecord, ReportView } from '@ade/contracts';
import { measure, type Measurement } from './evidence.js';

/** What the service itself stored. Tests read it from the site, never from the report. */
export interface SiteTruth {
    readonly records: readonly {
        readonly kind: string;
        readonly name: string;
        /** `human` for people, otherwise the account that created the record. */
        readonly owner: string;
        readonly present: boolean;
    }[];
    readonly humanChanges: number;
}
export interface AutonomyScore {
    /** Requests a person answered whose blocked path went on ÷ requests a person answered. */
    readonly resumedInterventions: Measurement;
    /** Markers in the ledger that belong to exactly one stored record ÷ stored test records. */
    readonly creation: Measurement;
    /** Stored test records that are gone at the end ÷ stored test records. */
    readonly cleanup: Measurement;
    /** Markers whose ledger entry contradicts the service. */
    readonly ledgerErrors: readonly string[];
    readonly duplicateRecords: number;
    readonly humanChanges: number;
    /** Repeated exploration of the same work ÷ exploring attempts that reached the browser. */
    readonly duplicateWork: Measurement;
    /** The part of the repeated work that a different worker had already done. */
    readonly acrossWorkers: number;
    readonly budgetOverruns: readonly string[];
    readonly unresolvedWrites: number;
}

function roleOf(view: ReportView, attempt: Attempt): string {
    return attempt.role ?? view.scope.role;
}
function continued(view: ReportView, request: InterventionRecord): boolean {
    const { condition } = request;
    const resolved = request.history.findLast((step) => step.to === 'Resolved');
    if (request.status !== 'Resolved' || !resolved) return false;
    // Finding the record settles the uncertain write. Nothing else was blocked.
    if (condition.type === 'marker') return true;
    const targets = new Set(request.affected.map((entry) => entry.actionId));
    if (condition.type === 'access' || condition.type === 'control')
        targets.add(condition.actionId);
    return view.attempts.some(
        (attempt) =>
            attempt.status === 'Observed' &&
            attempt.startedAt >= resolved.at &&
            (condition.type === 'session'
                ? roleOf(view, attempt) === condition.role
                : targets.has(attempt.actionId))
    );
}
function resumedInterventions(view: ReportView): Measurement {
    const answered = (view.autonomy?.interventions ?? []).filter((request) =>
        request.history.some((step) => step.actor === 'user' && step.to === 'Submitted')
    );
    return measure(answered.filter((request) => continued(view, request)).length, answered.length);
}

/** One marker can be the beginning of another, so only a whole word counts. */
function carries(name: string, marker: string): boolean {
    return name.split(/[^a-z0-9-]+/u).includes(marker);
}
function testData(view: ReportView, site: SiteTruth) {
    const stored = site.records.filter((record) => record.owner !== 'human');
    const resources = view.autonomy?.resources ?? [];
    const recordsOf = (marker: string) => stored.filter((record) => carries(record.name, marker));
    const accounted = resources.filter((item) => recordsOf(item.marker).length === 1);
    const wrong = resources.filter((item) => {
        const matching = recordsOf(item.marker);
        const claimed = item.cleanup.status === 'Cleaned';
        return matching.length === 0 || (claimed && matching.some((record) => record.present));
    });
    const names = new Set(stored.map((record) => JSON.stringify([record.kind, record.name])));
    return {
        creation: measure(new Set(accounted.map((item) => item.marker)).size, stored.length),
        cleanup: measure(stored.filter((record) => !record.present).length, stored.length),
        ledgerErrors: wrong.map((item) => item.marker),
        duplicateRecords: stored.length - names.size,
        humanChanges: site.humanChanges,
    };
}

/** Attempts that never reached the browser did no work, so their repetition is not counted. */
export function duplicateWork(view: ReportView): {
    readonly repeated: Measurement;
    readonly acrossWorkers: number;
} {
    const first = new Map<string, Attempt>();
    let repeated = 0;
    let acrossWorkers = 0;
    const done = view.attempts.filter(
        (item) => item.kind === 'explore' && !['Reserved', 'Rejected'].includes(item.status)
    );
    for (const attempt of done) {
        const { from, actionId, input, workerId } = attempt;
        const key = JSON.stringify([from, actionId, roleOf(view, attempt), input?.partition]);
        const earlier = first.get(key);
        if (!earlier) {
            first.set(key, attempt);
            continue;
        }
        repeated++;
        if (earlier.workerId !== workerId) acrossWorkers++;
    }
    return { repeated: measure(repeated, done.length), acrossWorkers };
}

/** Time spent on work. Older runs have no separate active clock. */
export function activeTime(view: ReportView): number {
    return view.run.lifecycle?.activeMs ?? view.durationMs;
}
/** The time limit only stops new work, so an action in progress may still finish within `graceMs`. */
export function budgetOverruns(view: ReportView, graceMs = 15_000): readonly string[] {
    const { used, aiCalls, limits } = view.run;
    const overruns = [
        [used > limits.maxActions, 'actions'],
        [view.attempts.length > used, 'unreserved-attempts'],
        [aiCalls > limits.maxAi, 'ai'],
        [activeTime(view) > limits.maxDurationMs + graceMs, 'time'],
    ] as const;
    return overruns.flatMap(([exceeded, name]) => (exceeded ? [name] : []));
}

export function evaluateAutonomy(view: ReportView, site: SiteTruth): AutonomyScore {
    const work = duplicateWork(view);
    return {
        resumedInterventions: resumedInterventions(view),
        ...testData(view, site),
        duplicateWork: work.repeated,
        acrossWorkers: work.acrossWorkers,
        budgetOverruns: budgetOverruns(view),
        unresolvedWrites: view.autonomy?.unresolvedWrites.length ?? 0,
    };
}

export interface RunSample {
    readonly view: ReportView;
    readonly score: { readonly recall: Measurement; readonly precision: Measurement };
}
export interface Comparison {
    readonly serialMs: number;
    readonly parallelMs: number;
    /** Above 1 when the parallel run was faster. Null when a duration is missing. */
    readonly speedup: number | null;
    /** Parallel minus serial. Null when either rate has no denominator. */
    readonly recallDelta: number | null;
    readonly precisionDelta: number | null;
    readonly duplicateWork: Measurement;
    readonly acrossWorkers: number;
}
function delta(serial: Measurement, parallel: Measurement): number | null {
    return serial.rate === null || parallel.rate === null ? null : parallel.rate - serial.rate;
}
/** Both runs must use the same site, exam and limits apart from the number of workers. */
export function compareRuns(serial: RunSample, parallel: RunSample): Comparison {
    const serialMs = activeTime(serial.view);
    const parallelMs = activeTime(parallel.view);
    const work = duplicateWork(parallel.view);
    return {
        serialMs,
        parallelMs,
        speedup: serialMs === 0 || parallelMs === 0 ? null : serialMs / parallelMs,
        recallDelta: delta(serial.score.recall, parallel.score.recall),
        precisionDelta: delta(serial.score.precision, parallel.score.precision),
        duplicateWork: work.repeated,
        acrossWorkers: work.acrossWorkers,
    };
}
