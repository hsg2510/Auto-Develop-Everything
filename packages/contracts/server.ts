import { z } from 'zod';
import { id, text } from './base.js';
import { runCardSchema, runDetailSchema, shownStatusSchema } from './library.js';

/** Every failed request answers with this. `correlationId` also appears in the server log. */
export const problemSchema = z
    .strictObject({ code: text, message: text, retryable: z.boolean(), correlationId: text })
    .readonly();
export type ProblemReport = z.infer<typeof problemSchema>;

export const acceptedSchema = z.strictObject({ serviceId: id, runId: id }).readonly();
export type Accepted = z.infer<typeof acceptedSchema>;
export const runListSchema = z.strictObject({ runs: z.array(runCardSchema).readonly() }).readonly();
export const liveRunSchema = runDetailSchema
    .unwrap()
    // Why the last order from this server could not be carried out.
    .extend({ problem: problemSchema.nullable() })
    .readonly();
export type LiveRun = z.infer<typeof liveRunSchema>;

/** The status that the caller saw. An order for a run that has moved on is refused. */
export const orderSchema = z.strictObject({ expectedStatus: shownStatusSchema }).readonly();
export const orderNameSchema = z.enum(['pause', 'resume', 'cancel']);
export type OrderName = z.infer<typeof orderNameSchema>;
export const answerSchema = z
    .strictObject({
        runId: id,
        decision: z.enum(['recheck', 'login', 'approve', 'defer', 'cancel']),
    })
    .readonly();
export type Answer = z.infer<typeof answerSchema>;
export const exportSchema = z.strictObject({ format: z.enum(['html', 'json']) }).readonly();
