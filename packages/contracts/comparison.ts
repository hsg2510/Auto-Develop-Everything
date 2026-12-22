import { z } from 'zod';
import { id, lines, n, text } from './base.js';

/** Codes, not sentences. Every reader words them for its own audience. */
export const changeStatusSchema = z.enum([
    // Seen for the first time. The feature may have existed before.
    'Added',
    'Modified',
    'Unchanged',
    // Missing in the later run. That alone never proves a removal.
    'NotObserved',
    // Known from a run before the earlier one of the two.
    'Reappeared',
    // Present in both runs, but at least one of them did not see it work.
    'Unconfirmed',
]);
export type ChangeStatus = z.infer<typeof changeStatusSchema>;
export const changeReasonSchema = z.enum([
    'page-new',
    'page-visited',
    'page-not-visited',
    'role-not-explored',
    'stopped-early',
    'left-for-later',
    'behavior-not-observed',
]);
export type ChangeReason = z.infer<typeof changeReasonSchema>;
export const limitationSchema = z.enum([
    'roles-differ',
    'permissions-differ',
    'base-stopped-early',
    'head-stopped-early',
    'head-incremental',
]);
export type Limitation = z.infer<typeof limitationSchema>;

const aspectSchema = z
    .strictObject({
        // A new name alone is a change of description, not of behaviour.
        kind: z.enum(['name', 'inputs', 'constraints', 'outcome']),
        before: lines,
        after: lines,
    })
    .readonly();
export type ChangedAspect = z.infer<typeof aspectSchema>;
const presenceSchema = z.enum(['both', 'base', 'head']);
const changeItemSchema = z
    .strictObject({
        featureId: id,
        // Differs from featureId when a renamed control was recognised by its address.
        baseFeatureId: id.nullable(),
        name: text,
        context: text,
        category: text,
        pages: lines,
        status: changeStatusSchema,
        reasons: z.array(changeReasonSchema).readonly(),
        aspects: z.array(aspectSchema).readonly(),
        roles: z.array(z.strictObject({ role: id, seen: presenceSchema })).readonly(),
        // Older run that the judgement relies on: it last saw the feature, or saw it work.
        earlierRunId: id.nullable(),
    })
    .readonly();
export type ChangeItem = z.infer<typeof changeItemSchema>;
const roleChangeSchema = z
    .strictObject({
        role: id,
        // Runs that explored the service in this role.
        explored: presenceSchema,
        both: n,
        base: n,
        head: n,
    })
    .readonly();
export type RoleChange = z.infer<typeof roleChangeSchema>;
const comparedRunSchema = z
    .strictObject({
        runId: id,
        revision: n,
        startedAt: n,
        features: n,
        roles: z.array(id).readonly(),
    })
    .readonly();
export const comparisonSchema = z
    .strictObject({
        serviceId: id,
        base: comparedRunSchema,
        head: comparedRunSchema,
        // Set when the runs looked at different targets. Then nothing is compared.
        blockers: z.array(z.enum(['origin', 'environment', 'role'])).readonly(),
        limitations: z.array(limitationSchema).readonly(),
        roles: z.array(roleChangeSchema).readonly(),
        items: z.array(changeItemSchema).readonly(),
    })
    .readonly();
export type Comparison = z.infer<typeof comparisonSchema>;
