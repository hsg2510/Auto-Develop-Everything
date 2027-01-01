import { z } from 'zod';
import { id, lines, n, text } from './base.js';
import {
    qaSignalSchema,
    qaStepSchema,
    qaTargetSchema,
    screenPathSchema,
    subjectIdSchema,
} from './qa.js';

/** Version of what check modules may export and ask for. */
export const AGENT_CONTRACT = 1;
export const checkIdSchema = z
    .string()
    .regex(/^[a-z][a-z\d]*(?:-[a-z\d]+)*$/u)
    .max(64);
export const agentDigestSchema = z.string().regex(/^[a-f\d]{24}$/u);
/** Relative to the project, with forward slashes and without a way out of it. */
export const projectPathSchema = text
    .min(1)
    .regex(/^(?!\/|[a-zA-Z]:)(?!(?:.*\/)?\.\.(?:\/|$))[^\\]+$/u);
const reason = z.string().trim().min(5).max(1000);

/** Selects elements that a person can see. Only one of the ways may be used. */
export const seeQuerySchema = z
    .strictObject({
        role: qaTargetSchema.unwrap().shape.role.optional(),
        name: text.optional(),
        label: text.min(1).optional(),
        css: z.string().min(1).max(500).optional(),
        // CSS of the area that must hold the elements.
        within: z.string().min(1).max(500).optional(),
        // Waits a short time until so many are visible. Zero asks for the current state at once.
        atLeast: z.int().min(0).max(500).default(1),
    })
    .refine(({ role, label, css }) => [role, label, css].filter(Boolean).length === 1)
    .refine(({ role, name }) => name === undefined || role !== undefined)
    .readonly();
export type SeeQuery = z.infer<typeof seeQuerySchema>;
/** The state of one element in the document, not what it was asked to be. */
export const seenElementSchema = z
    .strictObject({
        tag: text,
        type: text.nullable(),
        text,
        value: text.nullable(),
        // Label of the choice in a list.
        option: text.nullable(),
        checked: z.boolean().nullable(),
        disabled: z.boolean(),
        attributes: z.record(z.string(), text),
    })
    .readonly();
export type SeenElement = z.infer<typeof seenElementSchema>;
/** Path on the origin of the service. A full address or a protocol-relative one is refused. */
export const dataPathSchema = screenPathSchema;
export const appDataSchema = z.strictObject({ status: n, body: z.json() }).readonly();
export type AppData = z.infer<typeof appDataSchema>;

/** Everything that a check may ask the program to do. It reaches the service in no other way. */
export const checkCallSchema = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('act'), step: qaStepSchema }).readonly(),
    z.strictObject({ kind: z.literal('see'), query: seeQuerySchema }).readonly(),
    z.strictObject({ kind: z.literal('data'), path: dataPathSchema }).readonly(),
    z.strictObject({ kind: z.literal('page') }).readonly(),
]);
export type CheckCall = z.infer<typeof checkCallSchema>;
export type Json = z.infer<ReturnType<typeof z.json>>;

const editSchema = z
    .strictObject({
        // `*` stands for every entry of a list or a record.
        at: z
            .array(z.union([z.string().max(200), n]))
            .max(20)
            .readonly(),
        set: z.json(),
    })
    .readonly();
export type DataEdit = z.infer<typeof editSchema>;
const faultBase = {
    name: text.min(1),
    // Criterion that the service breaks while the fault is in place.
    breaks: subjectIdSchema,
};
/** A defect that the program puts into the page. The check has to notice it. */
export const checkFaultSchema = z.discriminatedUnion('kind', [
    z
        .strictObject({
            ...faultBase,
            // The page receives another answer than the service gave.
            kind: z.literal('data'),
            path: dataPathSchema,
            edits: z.array(editSchema).min(1).max(20).readonly(),
        })
        .readonly(),
    z
        .strictObject({
            ...faultBase,
            // The page shows something else than it was going to.
            kind: z.literal('page'),
            css: z.string().min(1).max(500),
            change: z.discriminatedUnion('to', [
                z.strictObject({ to: z.literal('text'), text }).readonly(),
                z.strictObject({ to: z.literal('value'), value: text }).readonly(),
                z.strictObject({ to: z.literal('checked'), checked: z.boolean() }).readonly(),
                z.strictObject({ to: z.literal('disabled'), disabled: z.boolean() }).readonly(),
                z.strictObject({ to: z.literal('removed') }).readonly(),
            ]),
        })
        .readonly(),
]);
export type CheckFault = z.infer<typeof checkFaultSchema>;

const evidenceSchema = z
    .strictObject({
        criterion: subjectIdSchema,
        // Copied from the document, or from `file`.
        quote: z.string().trim().min(2).max(2000),
        // A test or an example that was verified before. Never the implementation.
        file: projectPathSchema.optional(),
    })
    .readonly();
export type CheckEvidence = z.infer<typeof evidenceSchema>;
const sampleSchema = z.strictObject({ name: text.min(1), seen: z.json() }).readonly();
/** What a check module declares about itself. Its functions never leave the sandbox. */
export const checkCardSchema = z
    .strictObject({
        id: checkIdSchema,
        title: text.min(1),
        covers: z.array(subjectIdSchema).min(1).max(20).readonly(),
        // What goes wrong for whom when this breaks. Tells why the check exists.
        risk: reason,
        start: screenPathSchema,
        role: id.default('guest'),
        evidence: z.array(evidenceSchema).min(1).max(60).readonly(),
        // Files that taught the author how to use the screen. A change calls for a new proof.
        reads: z.array(projectPathSchema).max(60).default([]).readonly(),
        accepts: z.array(sampleSchema).min(1).max(40).readonly(),
        rejects: z
            .array(sampleSchema.unwrap().extend({ breaks: subjectIdSchema }).readonly())
            .min(1)
            .max(40)
            .readonly(),
        faults: z.array(checkFaultSchema).min(1).max(20).readonly(),
    })
    .readonly();
export type CheckCard = z.infer<typeof checkCardSchema>;
export const violationSchema = z
    .strictObject({ criterion: subjectIdSchema, expected: text.min(1), actual: text })
    .readonly();
export type Violation = z.infer<typeof violationSchema>;

/** `agent.json`, written by the author next to the checks. */
export const agentManifestSchema = z
    .strictObject({
        version: z.literal(AGENT_CONTRACT),
        // Criteria that these checks leave to someone else on purpose.
        excluded: z.array(z.strictObject({ id: subjectIdSchema, reason }).readonly()).readonly(),
        // Checks that fail because the service is wrong. Nothing else may be registered unproven.
        defects: z.array(z.strictObject({ check: checkIdSchema, reason }).readonly()).readonly(),
    })
    .readonly();
export type AgentManifest = z.infer<typeof agentManifestSchema>;

const digests = z.record(z.string(), agentDigestSchema);
/** What a proof was based on. */
export const checkBasisSchema = z
    .strictObject({ statements: digests, code: digests, files: digests })
    .readonly();
export type CheckBasis = z.infer<typeof checkBasisSchema>;
export const registeredCheckSchema = z
    .strictObject({
        card: checkCardSchema,
        // Digest of the module and of everything that it may import.
        module: agentDigestSchema,
        basis: checkBasisSchema,
        // `disputed`: it has never been seen to pass, because the service was already wrong.
        proof: z.enum(['proven', 'disputed']),
        provenAt: n,
    })
    .readonly();
export type RegisteredCheck = z.infer<typeof registeredCheckSchema>;
/** The version in use. Its files stand in a folder of their own that never changes. */
export const registrationSchema = z
    .strictObject({
        version: z.literal(AGENT_CONTRACT),
        id: agentDigestSchema,
        registeredAt: n,
        manifest: agentManifestSchema,
        checks: z.array(registeredCheckSchema).min(1).readonly(),
    })
    .readonly();
export type Registration = z.infer<typeof registrationSchema>;

export const checkProblemSchema = z.strictObject({ check: text, message: text }).readonly();
export type CheckProblem = z.infer<typeof checkProblemSchema>;
export const coverageSchema = z
    .strictObject({
        // Criteria on a screen that a registered check watches.
        checked: lines,
        // Only the title of a test names them. This agent did not run it.
        tested: lines,
        excluded: lines,
        uncovered: lines,
        deferred: lines.optional(),
    })
    .readonly();
export type AgentCoverage = z.infer<typeof coverageSchema>;
export const agentOutcomeSchema = z
    .strictObject({
        check: checkIdSchema,
        title: text,
        covers: z.array(subjectIdSchema).readonly(),
        // stale: the document has changed. unverified: nobody knows whether it still notices
        // defects, or its answer varies. blocked: it could not be carried out.
        result: z.enum(['passed', 'failed', 'stale', 'unverified', 'blocked', 'skipped']),
        reason: text.nullable(),
        violations: z.array(violationSchema).readonly(),
        signals: z.array(qaSignalSchema).readonly(),
        // Proven again in this run, because the code had changed.
        renewed: z.boolean(),
        capture: text.nullable(),
    })
    .readonly();
export type AgentOutcome = z.infer<typeof agentOutcomeSchema>;
export const agentVerdictSchema = z.enum(['passed', 'failed', 'incomplete']);
export type AgentVerdict = z.infer<typeof agentVerdictSchema>;
export const agentReportSchema = z
    .strictObject({
        version: z.literal(1),
        runId: id,
        agent: agentDigestSchema,
        origin: text,
        startedAt: n,
        finishedAt: n,
        // Whether `--only` left something out. The verdict then speaks of the selection alone.
        partial: z.boolean(),
        verdict: agentVerdictSchema,
        stopReason: z.enum(['TimeLimit', 'Cancelled']).nullable(),
        outcomes: z.array(agentOutcomeSchema).min(1).readonly(),
        coverage: coverageSchema,
    })
    .readonly();
export type AgentReport = z.infer<typeof agentReportSchema>;

/** Files that an author hands in. They replace those with the same name. */
export const agentDraftSchema = z
    .strictObject({
        files: z
            .array(
                z
                    .strictObject({
                        path: z.string().regex(/^(?:checks|lib)\/[a-z\d]+(?:-[a-z\d]+)*\.mjs$/u),
                        content: z.string().min(1).max(60_000),
                    })
                    .readonly()
            )
            .max(40)
            .readonly(),
        excluded: agentManifestSchema.unwrap().shape.excluded,
        defects: agentManifestSchema.unwrap().shape.defects,
    })
    .readonly();
export type AgentDraft = z.infer<typeof agentDraftSchema>;

const place = {
    project: text.default('.'),
    // Selects the folder of the agent. Without it the real path of the project does.
    name: z
        .string()
        .regex(/^[a-zA-Z\d][\w.-]{0,63}$/u)
        .optional(),
};
export const agentPlaceSchema = z.strictObject(place).readonly();
export type AgentPlace = z.infer<typeof agentPlaceSchema>;
const visit = {
    ...place,
    url: z.url({ protocol: /^https?$/u }).max(4096),
    isolated: z.boolean().default(false),
    workers: z.int().min(1).max(4).default(1),
    maxDurationMs: z
        .int()
        .min(1000)
        .max(6 * 3_600_000)
        .default(1_800_000),
};
export const agentVisitSchema = z.strictObject(visit).readonly();
export type AgentVisit = z.infer<typeof agentVisitSchema>;
export const agentRunSchema = z
    .strictObject({
        ...visit,
        // Checks, features or criteria. Empty means all.
        only: lines.default([]),
        e2e: z.boolean().optional(),
    })
    .readonly();
export type AgentRun = z.infer<typeof agentRunSchema>;
