import { z } from 'zod';

export const text = z.string().max(4096);
export const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const ids = z.array(id).readonly();
export const lines = z.array(text).readonly();
export const n = z.int().nonnegative();
export const effectSchema = z.enum([
    'read',
    'ui',
    'input',
    'create',
    'update',
    'delete',
    'external',
    'unknown',
]);
export type Effect = z.infer<typeof effectSchema>;
export const actionSchema = z
    .strictObject({
        id,
        kind: z.enum(['click', 'hover', 'fill', 'select', 'press', 'scroll']),
        name: text,
        role: text,
        context: text,
        disabled: z.boolean(),
        ambiguous: z.boolean(),
        sensitive: z.boolean(),
        href: text.optional(),
        submit: z.boolean().optional(),
        fieldType: text.optional(),
        constraints: lines.optional(),
        option: text.optional(),
        key: z.enum(['Enter', 'Escape', 'Space', 'ArrowDown']).optional(),
        checked: z.boolean().optional(),
        expanded: z.boolean().optional(),
        selected: z.boolean().optional(),
        filled: z.boolean().optional(),
        // A filled control that currently violates its own declared constraints.
        invalid: z.boolean().optional(),
    })
    .readonly();
export type ActionSpec = z.infer<typeof actionSchema>;
const networkSchema = z.strictObject({ method: text, path: text, status: n }).readonly();
/** What the page itself says about the session. Never contains account data or credentials. */
export const accessSchema = z
    .strictObject({
        kind: z.enum([
            'anonymous',
            'signed-in',
            'login-required',
            'mfa-required',
            'forbidden',
            'unknown',
        ]),
        // Same-origin address without a query, present when the page offers a login entry.
        loginUrl: text.optional(),
    })
    .readonly();
export type Access = z.infer<typeof accessSchema>;
export const observationSchema = z
    .strictObject({
        url: text,
        title: text,
        revision: id,
        actions: z.array(actionSchema).readonly(),
        dialogs: lines,
        headings: lines,
        summary: text,
        stable: z.boolean(),
        network: z.array(networkSchema).readonly(),
        access: accessSchema.optional(),
        // Visible explanations such as an empty list or a missing prerequisite.
        notices: lines.optional(),
    })
    .readonly();
export type Observation = z.infer<typeof observationSchema>;
export const scopeSchema = z
    .strictObject({
        serviceId: id,
        origin: text,
        environment: z.enum(['unknown', 'sandbox', 'staging', 'production']),
        role: id,
        isolated: z.boolean(),
        allow: z.array(effectSchema).readonly(),
        ai: z.boolean(),
        screenshots: z.boolean(),
        // Version 2 additionally requires proven ownership before changing an existing record.
        policyVersion: z.literal([1, 2]),
    })
    .readonly();
export type Scope = z.infer<typeof scopeSchema>;
export const limitsSchema = z
    .strictObject({
        maxActions: n,
        maxDepth: n,
        maxAi: n,
        maxDurationMs: n,
        stagnation: n,
        workers: n,
    })
    .readonly();
export type Limits = z.infer<typeof limitsSchema>;
export const stopSchema = z.enum([
    'Exhausted',
    'Waiting',
    'Stalled',
    'TimeLimit',
    'ActionLimit',
    'Cancelled',
    'Failed',
]);
export type StopReason = z.infer<typeof stopSchema>;
export const runStatusSchema = z.enum(['Running', 'Paused', 'Waiting', 'Finished']);
export type RunStatus = z.infer<typeof runStatusSchema>;
export const lifecycleSchema = z
    .strictObject({
        status: runStatusSchema,
        // User waits and process downtime are excluded from the active clock.
        activeMs: n,
        activeSince: n.nullable(),
        resumes: n,
    })
    .readonly();
export type Lifecycle = z.infer<typeof lifecycleSchema>;
export const runSchema = z
    .strictObject({
        version: z.literal(1),
        runId: id,
        serviceId: id,
        seq: n,
        used: n,
        aiCalls: n,
        stagnant: n,
        limits: limitsSchema,
        startedAt: n,
        stopReason: stopSchema.nullable(),
        // Absent in Phase 1 and 2 runs. Those runs can be reported but not resumed.
        lifecycle: lifecycleSchema.optional(),
    })
    .readonly();
export type RunMemento = z.infer<typeof runSchema>;
export const eventSchema = z
    .strictObject({
        id,
        seq: n,
        runId: id,
        serviceId: id,
        kind: z.enum([
            'RunStarted',
            'ObservationRecorded',
            'AttemptFinished',
            'TaskSettled',
            'SessionChanged',
            'InterventionChanged',
            'ResourceChanged',
            'PlanChanged',
            'PolicyAmended',
            'RecoveryRecorded',
            'RunPaused',
            'RunWaiting',
            'RunResumed',
            'RunFinished',
        ]),
    })
    .readonly();
export type RunEvent = z.infer<typeof eventSchema>;
export const evidenceSchema = z
    .strictObject({
        id,
        serviceId: id,
        runId: id,
        kind: z.enum(['snapshot', 'screenshot', 'source']),
        path: text,
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        bytes: n,
        capturedAt: n,
        collector: text,
        masked: z.boolean(),
        expiresAt: n.nullable(),
        missing: z.boolean().optional(),
    })
    .readonly();
export type Evidence = z.infer<typeof evidenceSchema>;
export const stateSchema = z
    .strictObject({
        id,
        template: text,
        instances: lines,
        observation: observationSchema,
        evidenceIds: ids,
        path: ids,
        // Session role that made this observation. Absent when it equals the scope role.
        role: id.optional(),
    })
    .readonly();
export type UIState = z.infer<typeof stateSchema>;
export const markerSchema = z.string().regex(/^ade-[a-z]{6}-[a-z0-9]{1,6}$/);
export const inputSchema = z
    .strictObject({
        partition: z.enum([
            'valid',
            'empty',
            'minimum',
            'maximum',
            'below-minimum',
            'above-maximum',
            'too-long',
            'fraction',
        ]),
        // Synthetic value generated by the agent. User data never enters this field.
        value: text,
        marker: markerSchema.optional(),
    })
    .readonly();
export type InputChoice = z.infer<typeof inputSchema>;
export const attemptSchema = z
    .strictObject({
        id,
        kind: z.enum(['seed', 'explore', 'replay', 'restore', 'reconcile', 'cleanup']),
        actionId: id,
        from: id.nullable(),
        featureId: id.nullable(),
        effect: effectSchema,
        status: z.enum(['Reserved', 'Dispatching', 'Observed', 'Unknown', 'Rejected', 'Failed']),
        reason: text.nullable(),
        startedAt: n,
        evidenceIds: ids,
        workerId: id.optional(),
        // Generation of the task lease that authorized this attempt.
        epoch: n.optional(),
        role: id.optional(),
        input: inputSchema.optional(),
        // Marker of the record this attempt is expected to create or change.
        marker: markerSchema.optional(),
    })
    .readonly();
export type Attempt = z.infer<typeof attemptSchema>;
export const transitionSchema = z
    .strictObject({
        id,
        from: id,
        to: id,
        attemptId: id,
        actionId: id,
        effect: text,
        evidenceIds: ids,
    })
    .readonly();
export type Transition = z.infer<typeof transitionSchema>;
export const levelSchema = z.enum([
    'Inferred',
    'Discovered',
    'Executed',
    'Observed',
    'Reproduced',
    'Verified',
]);
export type Level = z.infer<typeof levelSchema>;
export const claimSchema = z
    .strictObject({
        id,
        origin: z.enum(['browser', 'source', 'test', 'user', 'inference', 'rule']),
        level: levelSchema,
        statement: text,
        evidenceIds: ids,
        attemptId: id.nullable(),
        retracted: text.optional(),
    })
    .readonly();
export type Claim = z.infer<typeof claimSchema>;
const verdict = z.enum(['PASS', 'FAIL', 'INCONCLUSIVE', 'UNCHECKED']);
export const featureSchema = z
    .strictObject({
        id,
        name: text,
        description: text,
        category: text,
        context: text,
        aliases: lines,
        actionIds: ids,
        stateIds: ids,
        levels: z.array(levelSchema).readonly(),
        confidence: z.number().min(0).max(1),
        verdict,
        preconditions: lines,
        inputs: lines,
        constraints: lines,
        expectedEffects: lines,
        observedEffects: lines,
        sideEffects: lines,
        evidenceIds: ids,
        claims: z.array(claimSchema).readonly(),
        paths: z.array(ids).readonly(),
        checks: z
            .array(z.strictObject({ attemptId: id, ruleId: id, ruleVersion: n, verdict }))
            .readonly(),
        // Session roles in which the feature was visible.
        roles: ids.optional(),
    })
    .readonly();
export type FeatureRecord = z.infer<typeof featureSchema>;
export const relationSchema = z
    .strictObject({
        from: id,
        to: id,
        kind: z.enum([
            'CONTAINS',
            'REQUIRES',
            'ENABLES',
            'LEADS_TO',
            'ALTERNATIVE_TO',
            'CONFLICTS_WITH',
            'READS',
            'CREATES',
            'UPDATES',
            'DELETES',
        ]),
        basis: text,
    })
    .readonly();
export type FeatureRelation = z.infer<typeof relationSchema>;
export const scenarioSchema = z
    .strictObject({
        id,
        goal: text,
        preconditions: lines,
        actionIds: ids,
        stateId: id,
        effect: text,
    })
    .readonly();
export type ScenarioRecord = z.infer<typeof scenarioSchema>;
export const proposalSchema = z.strictObject({
    candidateId: id,
    name: text,
    category: text,
    expectedEffect: text,
    mergeWith: id.nullable(),
});
export type Proposal = z.infer<typeof proposalSchema>;
export const analysisSchema = z.strictObject({
    proposals: z.array(proposalSchema).max(50),
    nextActionIds: z.array(id).max(50),
    // ScenarioPlanner: ordered candidate IDs that serve one user goal.
    scenarios: z
        .array(z.strictObject({ goal: text, actionIds: z.array(id).max(8) }))
        .max(8)
        .default([]),
    // DomainAnalyzer: hypotheses about the record and rule behind a control.
    domain: z
        .array(z.strictObject({ candidateId: id, entity: text, rule: text }))
        .max(20)
        .default([]),
    // ResultInterpreter: explanation of the last change. It never decides a verdict.
    interpretation: z
        .strictObject({ summary: text, followUpIds: z.array(id).max(8) })
        .nullable()
        .default(null),
});
export type Analysis = z.infer<typeof analysisSchema>;
/** Shape a provider may return. Omitted roles are normalized to empty results. */
export type AnalysisDraft = z.input<typeof analysisSchema>;
export const pendingSchema = z.strictObject({ stateId: id, actionId: id, reason: text }).readonly();
export type Pending = z.infer<typeof pendingSchema>;
