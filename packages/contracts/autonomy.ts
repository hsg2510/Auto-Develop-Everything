import { z } from 'zod';
import {
    effectSchema,
    id,
    ids,
    inputSchema,
    lines,
    markerSchema,
    n,
    runStatusSchema,
    text,
} from './base.js';

export const loginSchema = z
    .strictObject({
        // Role name recorded for the authenticated session. It never grants permissions.
        role: id,
        account: id.default('primary'),
        // Text that the signed-in page shows for the expected account, such as a role label.
        label: text.optional(),
        // `never` keeps protected paths parked; `auto` tries a stored or assisted session.
        policy: z.enum(['auto', 'never']).default('auto'),
    })
    .readonly();
export type LoginPlan = z.infer<typeof loginSchema>;

/** One replayable step from the seed. Changing steps are never replayed. */
export const stepSchema = z
    .strictObject({
        actionId: id,
        from: id,
        to: id,
        effect: effectSchema,
        input: inputSchema.optional(),
    })
    .readonly();
export type Step = z.infer<typeof stepSchema>;
/** A screen that can be reached again by reading, in one session role. */
export const locationSchema = z
    .strictObject({ role: id, stateId: id.nullable(), path: z.array(stepSchema).readonly() })
    .readonly();
export type Location = z.infer<typeof locationSchema>;

export const interventionKindSchema = z.enum([
    'LoginRequired',
    'MfaRequired',
    'PermissionRequired',
    'DataRequired',
    'ApprovalRequired',
    'WriteConfirmation',
    'PaymentConfirmation',
    'UncertainWrite',
]);
export type InterventionKind = z.infer<typeof interventionKindSchema>;
export const interventionStatusSchema = z.enum([
    'Waiting',
    'Submitted',
    'Rechecking',
    'Resolved',
    'Deferred',
    'Cancelled',
]);
export type InterventionStatus = z.infer<typeof interventionStatusSchema>;
/** What must be observable before the blocked path may continue. */
export const conditionSchema = z.discriminatedUnion('type', [
    // A verified session exists for the role.
    z.strictObject({ type: z.literal('session'), role: id, account: id, loginUrl: text }),
    // The location no longer answers with a permission or login wall.
    z.strictObject({ type: z.literal('access'), location: locationSchema, actionId: id }),
    // The named control is present and enabled at the location.
    z.strictObject({ type: z.literal('control'), location: locationSchema, actionId: id }),
    // Exactly one record with this marker is visible at one of the locations.
    z.strictObject({
        type: z.literal('marker'),
        // Null when the change carries no marker. Then nothing on the page can prove it.
        marker: markerSchema.nullable(),
        attemptId: id,
        locations: z.array(locationSchema).readonly(),
    }),
    // The user extends the run policy. Only an isolated sandbox can satisfy it.
    z.strictObject({ type: z.literal('permission'), effect: effectSchema }),
    // The user agrees to use a control that pays, orders or refunds.
    z.strictObject({ type: z.literal('payment'), location: locationSchema, actionId: id }),
]);
export type Condition = z.infer<typeof conditionSchema>;
export const affectedSchema = z.strictObject({ stateId: id, actionId: id }).readonly();
export type Affected = z.infer<typeof affectedSchema>;
export const interventionSchema = z
    .strictObject({
        id,
        serviceId: id,
        runId: id,
        // Service, environment, account and required condition. Prevents repeated requests.
        key: text,
        kind: interventionKindSchema,
        status: interventionStatusSchema,
        reason: text,
        guide: text,
        condition: conditionSchema,
        recheck: text,
        affected: z.array(affectedSchema).readonly(),
        createdAt: n,
        updatedAt: n,
        history: z
            .array(
                z.strictObject({
                    at: n,
                    from: interventionStatusSchema.nullable(),
                    to: interventionStatusSchema,
                    actor: z.enum(['agent', 'user', 'verifier']),
                    note: text,
                })
            )
            .readonly(),
    })
    .readonly();
export type InterventionRecord = z.infer<typeof interventionSchema>;

export const requirementSchema = z
    .strictObject({
        id,
        role: id,
        stateId: id,
        // Control that stays unavailable until the data exists.
        actionId: id.nullable(),
        subject: text,
        basis: text,
        evidenceIds: ids,
        status: z.enum(['Open', 'Satisfied', 'Requested', 'Unsatisfiable']),
        source: z.enum(['existing', 'synthetic', 'user']).nullable(),
        resourceId: id.nullable(),
        requestId: id.nullable(),
    })
    .readonly();
export type RequirementRecord = z.infer<typeof requirementSchema>;

export const cleanupStatusSchema = z.enum([
    'Pending',
    'InProgress',
    'Cleaned',
    'Failed',
    'Unconfirmed',
    'Blocked',
    'Skipped',
]);
export type CleanupStatus = z.infer<typeof cleanupStatusSchema>;
export const resourceSchema = z
    .strictObject({
        id,
        serviceId: id,
        runId: id,
        role: id,
        // Kind of record as shown by the page, not a server table name.
        kind: text,
        marker: markerSchema,
        attemptId: id,
        createdAt: n,
        basis: text,
        evidenceIds: ids,
        location: locationSchema,
        // Region text last seen after the agent's own change. A difference means someone else edited it.
        appearance: text,
        dependsOn: ids,
        cleanup: z
            .strictObject({
                status: cleanupStatusSchema,
                reason: text.nullable(),
                attemptIds: ids,
                updatedAt: n,
            })
            .readonly(),
    })
    .readonly();
export type ResourceRecord = z.infer<typeof resourceSchema>;

export const sessionSchema = z
    .strictObject({
        // Opaque reference into the session vault. Cookies and tokens never leave the vault.
        id,
        role: id,
        account: id,
        status: z.enum(['Valid', 'Expired', 'Rejected']),
        // `skydive` appears only in records of earlier versions.
        method: z.enum(['saved', 'test-account', 'skydive', 'user']),
        // Names of the independent signals that Playwright confirmed.
        signals: lines,
        verifiedAt: n,
        expiresAt: n.nullable(),
    })
    .readonly();
export type SessionRecord = z.infer<typeof sessionSchema>;

export const leaseSchema = z
    .strictObject({
        taskKey: text,
        workerId: id,
        // Increases on every grant within a run. A commit must carry the current value.
        epoch: n,
        grantedAt: n,
        leaseUntil: n,
        // Exclusive locks held while the task runs, e.g. a record or the whole account.
        resources: lines,
    })
    .readonly();
export type Lease = z.infer<typeof leaseSchema>;
export const workerSchema = z
    .strictObject({
        id,
        roles: ids,
        tasks: n,
        attempts: n,
        discoveries: n,
        // Results refused because the lease had expired or moved to another worker.
        stale: n,
        startedAt: n,
        stoppedAt: n.nullable(),
    })
    .readonly();
export type WorkerRecord = z.infer<typeof workerSchema>;

export const reconciliationSchema = z
    .strictObject({
        attemptId: id,
        outcome: z.enum(['not-dispatched', 'confirmed', 'requeued', 'unresolved']),
        marker: markerSchema.nullable(),
        reason: text,
    })
    .readonly();
export type Reconciliation = z.infer<typeof reconciliationSchema>;
export const recoverySchema = z
    .strictObject({
        id,
        at: n,
        cause: z.enum(['interrupted', 'paused', 'waiting']),
        // Null when every checkpoint was unusable and the whole ledger was replayed.
        checkpointSeq: n.nullable(),
        replayed: n,
        discarded: lines,
        reconciled: z.array(reconciliationSchema).readonly(),
    })
    .readonly();
export type RecoveryRecord = z.infer<typeof recoverySchema>;

export const experimentSchema = z
    .strictObject({
        id,
        stateId: id,
        actionId: id,
        field: text,
        constraint: text,
        partition: inputSchema.unwrap().shape.partition,
        expected: z.enum(['accept', 'reject']),
        outcome: z.enum(['accepted', 'rejected', 'inconclusive']),
        attemptId: id,
        evidenceIds: ids,
    })
    .readonly();
export type ExperimentRecord = z.infer<typeof experimentSchema>;

export const planSchema = z
    .strictObject({
        id,
        goal: text,
        origin: z.enum(['observed', 'rule', 'model', 'source']),
        role: id,
        // Requirement IDs that must be satisfied first.
        requires: ids,
        steps: z
            .array(
                z.strictObject({
                    actionId: id,
                    // Null until the preceding steps have produced the screen.
                    stateId: id.nullable(),
                    name: text,
                    effect: effectSchema,
                    expect: text,
                })
            )
            .readonly(),
        status: z.enum(['Planned', 'Running', 'Completed', 'Blocked', 'Abandoned']),
        cursor: n,
        reason: text.nullable(),
    })
    .readonly();
export type PlanRecord = z.infer<typeof planSchema>;

export const hypothesisSchema = z
    .strictObject({
        id,
        origin: z.enum(['rule', 'inference']),
        stateId: id,
        actionId: id,
        entity: text,
        rule: text,
        status: z.enum(['Proposed', 'Supported', 'Refuted']),
        evidenceIds: ids,
    })
    .readonly();
export type HypothesisRecord = z.infer<typeof hypothesisSchema>;

/** Everything Phase 3 adds to a report. Missing as a whole for older runs. */
export const autonomySchema = z
    .strictObject({
        status: runStatusSchema,
        mode: z.enum(['autonomous', 'interactive']),
        login: loginSchema.nullable(),
        // Absent means the run cleans up the data it created when deletion is permitted.
        cleanup: z.boolean().optional(),
        // Earlier run whose confirmed features this one repeats only in samples.
        baseline: z.strictObject({ runId: id, revision: n }).readonly().optional(),
        sessions: z.array(sessionSchema).readonly(),
        interventions: z.array(interventionSchema).readonly(),
        requirements: z.array(requirementSchema).readonly(),
        resources: z.array(resourceSchema).readonly(),
        // Attempts whose effect on the service could not be established.
        unresolvedWrites: ids,
        workers: z.array(workerSchema).readonly(),
        recoveries: z.array(recoverySchema).readonly(),
        experiments: z.array(experimentSchema).readonly(),
        plans: z.array(planSchema).readonly(),
        hypotheses: z.array(hypothesisSchema).readonly(),
        amendments: z
            .array(
                z.strictObject({ at: n, effect: effectSchema, change: z.enum(['grant', 'revoke']) })
            )
            .readonly(),
    })
    .readonly();
export type AutonomyView = z.infer<typeof autonomySchema>;
