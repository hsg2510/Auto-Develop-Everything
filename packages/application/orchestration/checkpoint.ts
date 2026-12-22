import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
    checkpointSchema,
    ledgerSchema,
    reportSchema,
    type Checkpoint,
    type LedgerEntry,
    type Limits,
    type ReportView,
} from '@ade/contracts';
import { ExplorationRun } from '@ade/exploration';
import type { RunHistory } from '@ade/ports';
import { RunRecord, formats, type Plan } from './record.js';

const digest = (payload: string) => createHash('sha256').update(payload).digest('hex');
export function saveCheckpoint(
    record: RunRecord,
    cause: Checkpoint['cause'],
    createdAt: number
): Checkpoint {
    const payload = record.memento();
    const { serviceId, runId } = record.plan;
    const seq = record.run.snapshot().seq;
    return {
        version: 1,
        serviceId,
        runId,
        seq,
        createdAt,
        cause,
        formats,
        sha256: digest(payload),
        payload,
    };
}

export interface Reconstruction {
    readonly record: RunRecord;
    readonly checkpointSeq: number | null;
    readonly replayed: number;
    readonly discarded: readonly string[];
}
type Origin = Readonly<{ limits: Limits; startedAt: number }>;

/** A readable checkpoint of another format is not damage. Its queue has a different meaning. */
function open(plan: Plan, value: unknown): Checkpoint {
    const saved = checkpointSchema.parse(value);
    if (saved.runId !== plan.runId || saved.serviceId !== plan.serviceId)
        throw new Error('other-run');
    if (digest(saved.payload) !== saved.sha256) throw new Error('hash-mismatch');
    return saved;
}
function base(plan: Plan, value: unknown): { record: RunRecord; seq: number } | string {
    let saved: Checkpoint;
    try {
        saved = open(plan, value);
    } catch (error) {
        const known = error instanceof Error && /^[a-z-]+$/u.test(error.message);
        return known ? error.message : 'unreadable';
    }
    if (!isDeepStrictEqual(saved.formats, formats)) throw new Error('Incompatible run format');
    try {
        const record = RunRecord.restore(plan, saved.payload);
        if (record.run.snapshot().seq !== saved.seq) return 'sequence-mismatch';
        return { record, seq: saved.seq };
    } catch {
        return 'invalid-content';
    }
}
function replay(record: RunRecord, entries: readonly LedgerEntry[], from: number): number {
    let expected = from;
    for (const raw of entries) {
        if (raw.seq <= from) continue;
        const entry = ledgerSchema.parse(raw);
        expected++;
        if (entry.seq !== expected) throw new Error('Ledger has a gap');
        record.replay(entry);
    }
    return expected - from;
}
/** Newest usable checkpoint plus later ledger entries. Without one, the whole ledger is replayed. */
export function reconstruct(plan: Plan, origin: Origin, history: RunHistory): Reconstruction {
    const discarded: string[] = [];
    for (const [index, value] of history.checkpoints.entries()) {
        const found = base(plan, value);
        if (typeof found === 'string') {
            discarded.push(`checkpoint-${String(index + 1)}: ${found}`);
            continue;
        }
        const { record, seq } = found;
        const replayed = replay(record, history.entries, seq);
        return verified({ record, replayed, discarded, checkpointSeq: seq }, history);
    }
    const { limits, startedAt } = origin;
    const run = new ExplorationRun(plan.runId, plan.serviceId, limits, startedAt);
    const record = new RunRecord(plan, run);
    const replayed = replay(record, history.entries, 0);
    return verified({ record, replayed, discarded, checkpointSeq: null }, history);
}
function verified(result: Reconstruction, history: RunHistory): Reconstruction {
    const { record } = result;
    if (record.run.snapshot().seq !== history.revision)
        throw new Error('Run history is incomplete');
    // Reservations made after the last commit are budget already spent.
    const usage = record.usage();
    const used = Math.max(usage.used, history.attempts);
    record.run.recover({ ...usage, used, aiCalls: Math.max(usage.aiCalls, history.aiCalls) });
    for (const attempt of history.unsettled) record.writes.intend(attempt);
    return result;
}

const compared = [
    'revision',
    'features',
    'relations',
    'states',
    'transitions',
    'attempts',
    'evidence',
    'pending',
    'discoveries',
    'autonomy',
] as const;
/** The read model was stored with the last commit, so a correct reconstruction must equal it. */
export function assertMatches(record: RunRecord, stored: ReportView): void {
    const rebuilt = reportSchema.parse(record.view(stored.run.startedAt));
    const saved = reportSchema.parse(stored);
    const different = compared.filter(
        (key) => JSON.stringify(rebuilt[key]) !== JSON.stringify(saved[key])
    );
    if (different.length > 0)
        throw new Error('Recovered state differs from the stored run: ' + different.join(', '));
}
