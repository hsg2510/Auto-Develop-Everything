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
const ratio = z.number().min(0).max(1);
/** Part of a surface as a fraction of its size, so it means the same in another window. */
export const areaSchema = z
    .strictObject({ x: ratio, y: ratio, width: ratio, height: ratio })
    .readonly();
export type Area = z.infer<typeof areaSchema>;
/** Size in CSS pixels and device scale in which positions were read. */
export const viewSchema = z
    .strictObject({ width: n, height: n, scale: z.number().positive() })
    .readonly();
export type View = z.infer<typeof viewSchema>;
/** Something that is only drawn. Nothing but its look says that it can be used. */
export const visualSchema = z
    .strictObject({
        surface: id,
        kind: z.enum(['shape', 'blank']),
        area: areaSchema,
        // Point inside the shape. The middle of the area may lie outside of it.
        point: z.strictObject({ x: ratio, y: ratio }).readonly(),
        tone: z.string().regex(/^#[a-f0-9]{6}$/),
        view: viewSchema,
    })
    .readonly();
export type Visual = z.infer<typeof visualSchema>;
/** A canvas on the page. The picture itself is never kept, only a digest of what stands still. */
export const surfaceSchema = z
    .strictObject({
        id,
        name: text,
        technique: z.enum(['2d', 'webgl', 'unknown']),
        picture: id,
        // Some part of the picture changes by itself.
        moving: z.boolean(),
    })
    .readonly();
export type Surface = z.infer<typeof surfaceSchema>;
/** Part of a page that changes by itself. Its changes are never the result of an action. */
export const liveSchema = z
    .strictObject({
        name: text,
        source: z.enum(['timer', 'stream', 'unknown']),
        change: z.enum(['replace', 'append']),
    })
    .readonly();
export type LiveRegion = z.infer<typeof liveSchema>;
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
        // Using it could send a form whose password field is still empty.
        needsPassword: z.literal(true).optional(),
        // Present on a click or hover that aims at a drawn shape instead of an element.
        visual: visualSchema.optional(),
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
/** A file of another host that a page asked for. */
export const outsideSchema = z
    .strictObject({
        host: z.string().max(255),
        kind: z.enum(['style', 'font', 'image', 'script']),
        loaded: z.boolean(),
    })
    .readonly();
export type Outside = z.infer<typeof outsideSchema>;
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
        surfaces: z.array(surfaceSchema).readonly().optional(),
        live: z.array(liveSchema).readonly().optional(),
        outside: z.array(outsideSchema).readonly().optional(),
    })
    .readonly();
export type Observation = z.infer<typeof observationSchema>;
export const hostSchema = z.string().regex(/^[a-z\d.-]{1,253}(?::\d{1,5})?$/);
/** Company whose model may be asked about a service. The first one is the default. */
export const providerSchema = z.enum(['claude', 'codex']);
export type Provider = z.infer<typeof providerSchema>;
/** What a run records: a provider, or a model that the program brought along. */
export const modelSourceSchema = z.enum([...providerSchema.options, 'custom']);
export type ModelSource = z.infer<typeof modelSourceSchema>;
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
        // Shortest time between two opened pages. A browser waits for its turn.
        paceMs: n.max(2500).optional(),
        // Other hosts whose style, font and image files may be read, besides the built-in list.
        designHosts: z.array(hostSchema).max(20).readonly().optional(),
        // Other hosts whose scripts the service needs to work. Their design files load as well.
        scriptHosts: z.array(hostSchema).max(20).readonly().optional(),
        // The user accepts lasting changes on the real service. Payments still need an answer.
        liveChanges: z.literal(true).optional(),
        // Absent without AI and in runs that are older than the choice. Those asked Codex.
        provider: modelSourceSchema.optional(),
    })
    .readonly();
export type Scope = z.infer<typeof scopeSchema>;
/** Whether anything may be changed at all. What exactly is up to the allowed effects. */
export function changeable({ environment, isolated, liveChanges }: Scope): boolean {
    return liveChanges === true || (environment === 'sandbox' && isolated);
}
/** A limit of this size is never reached. Whoever shows a limit says so instead. */
export const UNLIMITED = Number.MAX_SAFE_INTEGER;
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
    // The service asked for fewer requests.
    'RateLimited',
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
/** One style and how many visible elements of a screen use it. */
const styleUse = <T extends z.ZodType>(value: T) =>
    z.array(z.strictObject({ value, uses: n }).readonly()).readonly();
export const typographySchema = z
    .strictObject({
        role: z.enum(['heading', 'body', 'control', 'label']),
        family: text,
        size: z.number(),
        weight: n,
        lineHeight: z.number().nullable(),
        color: text,
    })
    .readonly();
export type Typography = z.infer<typeof typographySchema>;
/** How a screen looks, measured once when it was new. Contains no text of the page. */
export const appearanceSchema = z
    .strictObject({
        view: viewSchema,
        language: text,
        typography: styleUse(typographySchema),
        // Computed colours as #rrggbb, by what they paint.
        colors: styleUse(
            z
                .strictObject({ paints: z.enum(['text', 'background', 'border']), color: text })
                .readonly()
        ),
        spacing: styleUse(z.number()),
        radii: styleUse(z.number()),
        // Changes of style that a control declares, such as `background-color 150ms`.
        motions: styleUse(text),
    })
    .readonly();
export type Appearance = z.infer<typeof appearanceSchema>;
const spotSchema = z.strictObject({ actionId: id, x: n, y: n, width: n, height: n }).readonly();
/** The capture of a whole screen and where its controls are, all in pixels of the image. */
export const pictureSchema = z
    .strictObject({
        evidenceId: id,
        width: n,
        height: n,
        // How far down the page the capture begins. Absent at the top.
        start: n.optional(),
        // The part that was visible without scrolling.
        view: z.strictObject({ top: n, height: n }).readonly(),
        // False when the screen goes on beyond the capture.
        whole: z.boolean(),
        spots: z.array(spotSchema).readonly(),
    })
    .readonly();
export type Picture = z.infer<typeof pictureSchema>;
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
        appearance: appearanceSchema.optional(),
        picture: pictureSchema.optional(),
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
        // The network refused every change during this attempt, and none was requested.
        local: z.literal(true).optional(),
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
