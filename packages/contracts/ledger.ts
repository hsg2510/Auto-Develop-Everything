import { z } from 'zod';
import {
    analysisSchema,
    appearanceSchema,
    pictureSchema,
    attemptSchema,
    effectSchema,
    evidenceSchema,
    id,
    n,
    observationSchema,
    pendingSchema,
    stopSchema,
    text,
} from './base.js';
import {
    experimentSchema,
    hypothesisSchema,
    interventionSchema,
    planSchema,
    recoverySchema,
    requirementSchema,
    resourceSchema,
    sessionSchema,
    stepSchema,
    workerSchema,
} from './autonomy.js';

/** How a leased task left the queue. A requeued task becomes selectable again. */
export const settlementSchema = z
    .strictObject({
        taskKey: text,
        outcome: z.enum(['completed', 'held', 'requeued']),
        reason: text.nullable(),
    })
    .readonly();
export type Settlement = z.infer<typeof settlementSchema>;

const changeSchema = z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('started') }),
    // The project that the user approved for this run was read. The evidence holds what was found.
    z.strictObject({ type: z.literal('sourced'), evidence: evidenceSchema }),
    z.strictObject({
        type: z.literal('observed'),
        // Null for a late UI change that no attempt caused.
        attempt: attemptSchema.nullable(),
        role: id,
        path: z.array(stepSchema).readonly(),
        // Observation taken immediately before the dispatch, null for a seed.
        before: observationSchema.nullable(),
        beforeEvidenceIds: z.array(id).readonly(),
        observation: observationSchema,
        evidence: z.array(evidenceSchema).readonly(),
        analysis: analysisSchema.nullable(),
        settles: settlementSchema.nullable(),
        // Measured only for a screen that was new.
        appearance: appearanceSchema.optional(),
        picture: pictureSchema.optional(),
    }),
    // Concluded without an observation of its own: refused, unknown, or linked by a later lookup.
    z.strictObject({
        type: z.literal('failed'),
        attempt: attemptSchema,
        settles: settlementSchema.nullable(),
    }),
    z.strictObject({ type: z.literal('settled'), settles: settlementSchema }),
    z.strictObject({ type: z.literal('held'), entries: z.array(pendingSchema).readonly() }),
    z.strictObject({ type: z.literal('session'), session: sessionSchema }),
    // Aggregates own their transitions. The ledger stores the resulting record.
    z.strictObject({ type: z.literal('intervention'), record: interventionSchema }),
    z.strictObject({ type: z.literal('requirement'), record: requirementSchema }),
    z.strictObject({ type: z.literal('resource'), record: resourceSchema }),
    z.strictObject({ type: z.literal('plan'), record: planSchema }),
    z.strictObject({ type: z.literal('experiment'), record: experimentSchema }),
    z.strictObject({ type: z.literal('hypothesis'), record: hypothesisSchema }),
    z.strictObject({ type: z.literal('worker'), record: workerSchema }),
    z.strictObject({
        type: z.literal('policy'),
        effect: effectSchema,
        change: z.enum(['grant', 'revoke']),
    }),
    z.strictObject({ type: z.literal('recovery'), record: recoverySchema }),
    z.strictObject({ type: z.literal('paused') }),
    z.strictObject({ type: z.literal('waiting') }),
    z.strictObject({ type: z.literal('resumed') }),
    z.strictObject({ type: z.literal('finished'), reason: stopSchema }),
]);
export type LedgerChange = z.infer<typeof changeSchema>;

/** Counters at commit time, so replay restores the shared budget without recounting work. */
export const usageSchema = z
    .strictObject({ used: n, aiCalls: n, stagnant: n, activeMs: n })
    .readonly();
export type Usage = z.infer<typeof usageSchema>;
export const ledgerSchema = z
    .strictObject({
        version: z.literal(1),
        seq: n,
        at: n,
        usage: usageSchema,
        warnings: z.array(text).readonly(),
        // Committed together: for example an observed save and the record it created.
        changes: z.array(changeSchema).min(1).readonly(),
    })
    .readonly();
export type LedgerEntry = z.infer<typeof ledgerSchema>;

/** Versions whose meaning a restored queue depends on. */
export const formatsSchema = z
    .strictObject({ policy: n, strategy: n, fingerprint: n, ledger: n })
    .readonly();
export type Formats = z.infer<typeof formatsSchema>;
export const checkpointSchema = z
    .strictObject({
        version: z.literal(1),
        serviceId: id,
        runId: id,
        seq: n,
        createdAt: n,
        cause: z.enum(['interval', 'paused', 'waiting', 'resumed', 'finished']),
        formats: formatsSchema,
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        // Serialized mementos. The hash is checked before anything is parsed.
        payload: z.string(),
    })
    .readonly();
export type Checkpoint = z.infer<typeof checkpointSchema>;

/** A request from another process. The run owner applies it through the domain. */
export const commandSchema = z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('pause') }),
    z.strictObject({ type: z.literal('cancel') }),
    z.strictObject({
        type: z.literal('resolve'),
        requestId: id,
        decision: z.enum(['recheck', 'login', 'approve', 'defer', 'cancel']),
    }),
]);
export type RunCommand = z.infer<typeof commandSchema>;
export type Decision = Extract<RunCommand, { type: 'resolve' }>['decision'];
