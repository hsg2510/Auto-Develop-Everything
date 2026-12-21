import { z } from 'zod';

const text = z.string().max(4096);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const ids = z.array(id).readonly();
const lines = z.array(text).readonly();
const n = z.int().nonnegative();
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
    })
    .readonly();
export type ActionSpec = z.infer<typeof actionSchema>;
const networkSchema = z.strictObject({ method: text, path: text, status: n }).readonly();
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
        policyVersion: z.literal(1),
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
    })
    .readonly();
export type RunMemento = z.infer<typeof runSchema>;
export const eventSchema = z
    .strictObject({
        id,
        seq: n,
        runId: id,
        serviceId: id,
        kind: z.enum(['RunStarted', 'ObservationRecorded', 'AttemptFinished', 'RunFinished']),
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
    })
    .readonly();
export type UIState = z.infer<typeof stateSchema>;
export const attemptSchema = z
    .strictObject({
        id,
        kind: z.enum(['seed', 'explore', 'replay', 'restore']),
        actionId: id,
        from: id.nullable(),
        featureId: id.nullable(),
        effect: effectSchema,
        status: z.enum(['Dispatching', 'Observed', 'Unknown', 'Rejected', 'Failed']),
        reason: text.nullable(),
        startedAt: n,
        evidenceIds: ids,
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
});
export type Analysis = z.infer<typeof analysisSchema>;
export const pendingSchema = z.strictObject({ stateId: id, actionId: id, reason: text }).readonly();
export type Pending = z.infer<typeof pendingSchema>;
export const reportSchema = z
    .strictObject({
        schemaVersion: z.literal(1),
        revision: n,
        serviceId: id,
        runId: id,
        scope: scopeSchema,
        url: text,
        profile: z.enum(['quick', 'standard', 'deep', 'test']),
        strategy: z.enum(['bfs', 'dfs', 'mixed']),
        run: runSchema,
        durationMs: n,
        partial: z.boolean(),
        diagnostics: lines,
        features: z.array(featureSchema).readonly(),
        relations: z.array(relationSchema).readonly(),
        states: z.array(stateSchema).readonly(),
        transitions: z.array(transitionSchema).readonly(),
        attempts: z.array(attemptSchema).readonly(),
        evidence: z.array(evidenceSchema).readonly(),
        scenarios: z.array(scenarioSchema).readonly(),
        pending: z.array(pendingSchema).readonly(),
        discoveries: z
            .array(z.strictObject({ id, name: text, context: text, featureId: id }))
            .readonly(),
    })
    .readonly();
export type ReportView = z.infer<typeof reportSchema>;
export type Format = 'json' | 'html';
export type ReportFile = Readonly<{ name: string; content: string }>;
export type Receipt = Readonly<{
    serviceId: string;
    runId: string;
    revision: number;
    files: readonly string[];
    stopReason: StopReason | null;
    features: number;
}>;

export const requestSchema = z.strictObject({
    url: z.string().min(1).max(2048),
    profile: reportSchema.unwrap().shape.profile.optional(),
    strategy: reportSchema.unwrap().shape.strategy.optional(),
    environment: scopeSchema.unwrap().shape.environment.optional(),
    serviceId: id.max(80).optional(),
    role: id.optional(),
    isolated: z.boolean().optional(),
    allowLocal: z.boolean().optional(),
    allow: z.array(effectSchema).readonly().optional(),
    screenshots: z.boolean().optional(),
    ai: z.boolean().optional(),
    maxActions: n.min(1).optional(),
    maxDepth: n.min(1).optional(),
    maxAi: n.optional(),
    maxDurationMs: n.min(1).optional(),
    stagnation: n.min(1).optional(),
});
export type ExploreRequest = z.infer<typeof requestSchema>;
