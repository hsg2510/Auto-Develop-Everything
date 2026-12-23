import { z } from 'zod';
import {
    attemptSchema,
    effectSchema,
    evidenceSchema,
    featureSchema,
    id,
    lines,
    n,
    pendingSchema,
    relationSchema,
    runSchema,
    scenarioSchema,
    scopeSchema,
    stateSchema,
    text,
    transitionSchema,
    type RunStatus,
    type StopReason,
} from './base.js';
import { autonomySchema, loginSchema, type InterventionRecord } from './autonomy.js';
import { insightSchema } from './insight.js';
import { sourceRequestSchema, sourceViewSchema } from './source.js';

export const reportSchema = z
    .strictObject({
        // Version 1 reports predate autonomous execution and never carry `autonomy`.
        schemaVersion: z.literal([1, 2]),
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
        autonomy: autonomySchema.optional(),
        // Derived from the rest when a report is built. Never stored with the run.
        insight: insightSchema.optional(),
        // Present when the user had a project analyzed for this run. Derived like the insight.
        source: sourceViewSchema.optional(),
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
    /** Absent for runs recorded before lifecycle tracking existed. */
    status?: RunStatus;
    openRequests?: number;
}>;

/** State of a run as another process sees it, without its contents. */
export type RunSummary = Readonly<{
    serviceId: string;
    runId: string;
    revision: number;
    // Interrupted: unfinished, but no live process owns it. Unsupported: recorded before resuming existed.
    status: RunStatus | 'Interrupted' | 'Unsupported';
    active: boolean;
    requests: readonly InterventionRecord[];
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
    // No end by time, attempts or model calls. The run ends when nothing new is left to try.
    unlimited: z.boolean().optional(),
    mode: z.enum(['autonomous', 'interactive']).optional(),
    workers: n.min(1).max(4).optional(),
    paceMs: n.max(2500).optional(),
    designHosts: scopeSchema.unwrap().shape.designHosts,
    scriptHosts: scopeSchema.unwrap().shape.scriptHosts,
    // Uses controls that change data on a real service. Payments are always asked first.
    liveChanges: z.boolean().optional(),
    login: loginSchema.optional(),
    cleanup: z.boolean().optional(),
    // Finished run of the same service to build on, or the most recent comparable one.
    since: z.union([z.literal('latest'), id]).optional(),
    // Project of the service on this computer. Only the CLI and the SDK accept one.
    source: sourceRequestSchema.optional(),
});
export type ExploreRequest = z.infer<typeof requestSchema>;
export const resumeSchema = z.strictObject({
    runId: id,
    mode: z.enum(['autonomous', 'interactive']).optional(),
    // Replaces the allowed effects. Extending them needs an isolated sandbox, as for a new run.
    allow: z.array(effectSchema).readonly().optional(),
});
export type ResumeRequest = z.infer<typeof resumeSchema>;
