import { z } from 'zod';
import { id, limitsSchema, n, runStatusSchema, scopeSchema, stopSchema, text } from './base.js';
import { interventionSchema } from './autonomy.js';

// Interrupted: unfinished, but no live process owns it. Unsupported: recorded before resuming existed.
export const shownStatusSchema = z.enum([...runStatusSchema.options, 'Interrupted', 'Unsupported']);
export type ShownStatus = z.infer<typeof shownStatusSchema>;

/** A run as a list shows it. Reading it never opens the contents of the run. */
export const runCardSchema = z
    .strictObject({
        serviceId: id,
        runId: id,
        revision: n,
        url: text,
        origin: text,
        environment: scopeSchema.unwrap().shape.environment,
        role: id,
        status: shownStatusSchema,
        // True while a live process works on it.
        active: z.boolean(),
        stopReason: stopSchema.nullable(),
        startedAt: n,
        activeMs: n,
        used: n,
        aiCalls: n,
        limits: limitsSchema,
        features: n,
        states: n,
        openRequests: n,
        baselineRunId: id.nullable(),
    })
    .readonly();
export type RunCard = z.infer<typeof runCardSchema>;
/** A list entry together with what the run needs from the user. */
export const runDetailSchema = z
    .strictObject({ run: runCardSchema, requests: z.array(interventionSchema).readonly() })
    .readonly();
export type RunDetail = z.infer<typeof runDetailSchema>;
