import { z } from 'zod';
import { areaSchema, id, ids, lines, liveSchema, n, text, viewSchema } from './base.js';
import { appearanceSchema, surfaceSchema } from './base.js';

/** A drawn shape and what using it has shown. Its look alone is never a result. */
export const visualFindingSchema = z
    .strictObject({
        actionId: id,
        featureId: id.nullable(),
        stateId: id,
        surface: text,
        technique: surfaceSchema.unwrap().shape.technique,
        name: text,
        kind: z.enum(['shape', 'blank']),
        area: areaSchema,
        tone: text,
        // Candidate: only seen. Confirmed: using it changed the page. Inert: it changed nothing.
        status: z.enum(['Candidate', 'Confirmed', 'Inert']),
        effects: lines,
        // Why a candidate was not used, for example a missing permission.
        reason: text.nullable(),
        attemptIds: ids,
        evidenceIds: ids,
    })
    .readonly();
export type VisualFinding = z.infer<typeof visualFindingSchema>;

export const liveFindingSchema = z
    .strictObject({
        ...liveSchema.unwrap().shape,
        template: text,
        role: id,
        stateIds: ids,
    })
    .readonly();
export type LiveFinding = z.infer<typeof liveFindingSchema>;

/** One setting of the page, such as a filled field or a chosen option. */
export const factorSchema = z
    .strictObject({
        actionId: id,
        name: text,
        kind: z.enum(['filled', 'selected', 'checked']),
        // Chosen option. Null when any value will do.
        value: text.nullable(),
    })
    .readonly();
export type Factor = z.infer<typeof factorSchema>;
export const trialSchema = z
    .strictObject({
        // Setting that was left out. Null for the trial with all of them.
        without: id.nullable(),
        // Another option that was chosen in its place.
        instead: text.optional(),
        available: z.boolean(),
        stateIds: ids,
        // Separate attempts that ended in this combination with this result.
        attemptIds: ids,
        evidenceIds: ids,
    })
    .readonly();
export type Trial = z.infer<typeof trialSchema>;
/** Settings that a control needs at the same time. */
export const conditionRuleSchema = z
    .strictObject({
        id,
        actionId: id,
        featureId: id.nullable(),
        name: text,
        template: text,
        role: id,
        // Whether the control is shown but disabled without them, or not shown at all.
        otherwise: z.enum(['disabled', 'absent']),
        factors: z.array(factorSchema).readonly(),
        // Supported: every setting was left out once and the control was not available.
        status: z.enum(['Proposed', 'Supported']),
        // Every trial ended the same way at least twice.
        reproduced: z.boolean(),
        trials: z.array(trialSchema).readonly(),
    })
    .readonly();
export type ConditionRule = z.infer<typeof conditionRuleSchema>;

export const entitySchema = z
    .strictObject({
        id,
        name: text,
        fields: z
            .array(
                z
                    .strictObject({
                        actionId: id,
                        name: text,
                        type: text,
                        required: z.boolean(),
                        options: lines,
                        rules: z
                            .array(
                                z
                                    .strictObject({
                                        rule: text,
                                        status: z.enum(['Proposed', 'Supported', 'Refuted']),
                                        evidenceIds: ids,
                                    })
                                    .readonly()
                            )
                            .readonly(),
                    })
                    .readonly()
            )
            .readonly(),
        // What people can do with a record, and whether a result was seen.
        operations: z
            .array(
                z
                    .strictObject({
                        effect: z.enum(['create', 'read', 'update', 'delete']),
                        featureId: id,
                        name: text,
                        observed: z.boolean(),
                    })
                    .readonly()
            )
            .readonly(),
        // Statements of the model. No observation supports them.
        guesses: lines,
        evidenceIds: ids,
    })
    .readonly();
export type EntityModel = z.infer<typeof entitySchema>;

/** Styles in use, kept apart for each window size and language. */
export const designSchema = z
    .strictObject({
        view: viewSchema,
        language: text,
        stateIds: ids,
        typography: appearanceSchema.unwrap().shape.typography,
        colors: appearanceSchema.unwrap().shape.colors,
        spacing: appearanceSchema.unwrap().shape.spacing,
        radii: appearanceSchema.unwrap().shape.radii,
        motions: appearanceSchema.unwrap().shape.motions,
    })
    .readonly();
export type DesignProfile = z.infer<typeof designSchema>;

/** The shortest way from the start to a feature over observed transitions. */
export const routeSchema = z
    .strictObject({
        featureId: id,
        role: id,
        steps: z
            .array(z.strictObject({ stateId: id, actionId: id, name: text }).readonly())
            .readonly(),
        // Steps of the first way that led to the feature while it could be used.
        discovered: n,
        // The run went exactly this way. Otherwise it is put together from observed parts.
        walked: z.boolean(),
    })
    .readonly();
export type Route = z.infer<typeof routeSchema>;

/** What the records of one run add up to. Every entry refers to its evidence. */
export const insightSchema = z
    .strictObject({
        visuals: z.array(visualFindingSchema).readonly(),
        live: z.array(liveFindingSchema).readonly(),
        conditions: z.array(conditionRuleSchema).readonly(),
        entities: z.array(entitySchema).readonly(),
        designs: z.array(designSchema).readonly(),
        routes: z.array(routeSchema).readonly(),
    })
    .readonly();
export type Insight = z.infer<typeof insightSchema>;
