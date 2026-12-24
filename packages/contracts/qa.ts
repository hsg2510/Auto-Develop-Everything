import { z } from 'zod';
import { id, lines, n, text } from './base.js';

// `TODO-ADD` names a feature, `TODO-ADD-01` a criterion and `TODO-ADD-Q01` a question for QA.
const feature = String.raw`[A-Z]{2}[A-Z\d]*(?:-[A-Z]{2}[A-Z\d]*)*`;
export const featureIdSchema = z.string().regex(new RegExp(`^(?!BUG(?:-|$))${feature}$`, 'u'));
export const criterionIdSchema = z
    .string()
    .regex(new RegExp(String.raw`^${feature}-\d{2,3}$`, 'u'));
export const probeIdSchema = z.string().regex(new RegExp(String.raw`^${feature}-Q\d{2,3}$`, 'u'));
export const subjectIdSchema = z.union([criterionIdSchema, probeIdSchema]);
export const bugIdSchema = z.string().regex(/^BUG-[\dA-F]{8}$/u);
/** Address inside the service, such as `/todos` or `/#/runs`. */
export const screenPathSchema = z
    .string()
    .max(1024)
    .regex(/^\/(?!\/)[^\s\\]*$/u);
const digestSchema = z.string().regex(/^[a-f\d]{24}$/u);
const riskSchema = z.enum(['high', 'normal', 'low']);
export type QaRisk = z.infer<typeof riskSchema>;
export const testLevelSchema = z.enum(['unit', 'e2e']);
export type TestLevel = z.infer<typeof testLevelSchema>;

/** One statement that must hold. `check` names who proves it: a test, or QA where no test can. */
export const criterionSchema = z
    .strictObject({
        id: criterionIdSchema,
        title: text.min(1),
        given: lines,
        when: lines,
        expected: z.array(text.min(1)).min(1).readonly(),
        check: z.enum(['unit', 'e2e', 'qa']),
        risk: riskSchema,
        // Whether `expected` lists the rows of a decision table, which exclude each other.
        byCase: z.boolean(),
        line: n,
    })
    .readonly();
export type Criterion = z.infer<typeof criterionSchema>;
export const probeSchema = z
    .strictObject({ id: probeIdSchema, question: text.min(1), line: n })
    .readonly();
export type Probe = z.infer<typeof probeSchema>;
export const fieldRuleSchema = z
    .strictObject({ name: text, kind: text, required: z.boolean(), accepts: text, rejects: text })
    .readonly();
export type FieldRule = z.infer<typeof fieldRuleSchema>;
/** One feature document of the project under development. */
export const specSchema = z
    .strictObject({
        id: featureIdSchema,
        title: text.min(1),
        // Only a `ready` feature is implemented and tested, so that QA may look at it.
        status: z.enum(['draft', 'ready', 'retired']),
        file: text,
        // Null for a feature without a screen. Tests alone prove such a feature.
        route: screenPathSchema.nullable(),
        roles: z.array(id).min(1).readonly(),
        code: lines,
        // Digest of the files in `code`. A change makes earlier QA results out of date.
        codeDigest: digestSchema,
        purpose: text,
        // What the feature leaves out on purpose. Its absence is no defect.
        exclusions: lines,
        preconditions: lines,
        criteria: z.array(criterionSchema).readonly(),
        fields: z.array(fieldRuleSchema).readonly(),
        probes: z.array(probeSchema).readonly(),
        unknowns: lines,
    })
    .readonly();
export type Spec = z.infer<typeof specSchema>;
/** Something in a document that a program cannot read or that contradicts another document. */
export const specProblemSchema = z.strictObject({ file: text, line: n, message: text }).readonly();
export type SpecProblem = z.infer<typeof specProblemSchema>;
export const testCaseSchema = z
    .strictObject({
        file: text,
        line: n,
        title: text,
        level: testLevelSchema,
        // Criteria and bugs that the title names.
        ids: lines,
        // False for a skipped, unfinished or expected-to-fail test. It proves nothing.
        active: z.boolean(),
    })
    .readonly();
export type TestCase = z.infer<typeof testCaseSchema>;

/**
 * Texts may contain `{{unique}}`, which differs in every visit, and `{{account.id}}` or
 * `{{account.secret}}`, which only the browser adapter can fill in.
 */
export const qaTargetSchema = z
    .strictObject({
        role: z.string().regex(/^[a-z]{1,32}$/u),
        name: text,
        // Text of the row, entry or dialog that holds the control. Needed when names repeat.
        inside: text.min(1).optional(),
    })
    .readonly();
export type QaTarget = z.infer<typeof qaTargetSchema>;
export const qaStepSchema = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('open'), path: screenPathSchema }).readonly(),
    z.strictObject({ kind: z.literal('reload') }).readonly(),
    z.strictObject({ kind: z.literal('back') }).readonly(),
    z.strictObject({ kind: z.literal('click'), target: qaTargetSchema }).readonly(),
    // Two clicks without a pause, as an impatient person makes them.
    z.strictObject({ kind: z.literal('double-click'), target: qaTargetSchema }).readonly(),
    z.strictObject({ kind: z.literal('hover'), target: qaTargetSchema }).readonly(),
    z.strictObject({ kind: z.literal('fill'), target: qaTargetSchema, value: text }).readonly(),
    z.strictObject({ kind: z.literal('select'), target: qaTargetSchema, option: text }).readonly(),
    z
        .strictObject({
            kind: z.literal('press'),
            key: z.enum(['Enter', 'Escape', 'Space', 'Tab', 'ArrowDown', 'ArrowUp']),
        })
        .readonly(),
    z.strictObject({ kind: z.literal('resize'), screen: z.enum(['phone', 'desktop']) }).readonly(),
    // Changes nothing. A later `same` check compares with what this part of the page shows now.
    z.strictObject({ kind: z.literal('remember'), target: qaTargetSchema }).readonly(),
]);
export type QaStep = z.infer<typeof qaStepSchema>;
/** A condition that must hold after the steps. Code decides whether it does, never a model. */
export const qaCheckSchema = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('text'), text: text.min(1), present: z.boolean() }).readonly(),
    z.strictObject({ kind: z.literal('count'), text: text.min(1), count: n }).readonly(),
    z
        .strictObject({
            kind: z.literal('control'),
            target: qaTargetSchema,
            state: z.enum(['visible', 'hidden', 'enabled', 'disabled', 'checked', 'unchecked']),
        })
        .readonly(),
    z.strictObject({ kind: z.literal('value'), target: qaTargetSchema, value: text }).readonly(),
    // Shows the same texts, values and choices in the same order as when it was remembered.
    z.strictObject({ kind: z.literal('same'), target: qaTargetSchema }).readonly(),
    z.strictObject({ kind: z.literal('address'), path: screenPathSchema }).readonly(),
    // No error of this kind since the visit began.
    z
        .strictObject({
            kind: z.literal('clean'),
            signal: z.enum(['page-error', 'server-error']),
        })
        .readonly(),
]);
export type QaCheck = z.infer<typeof qaCheckSchema>;
export const qaCheckResultSchema = z
    .strictObject({ check: qaCheckSchema, held: z.boolean() })
    .readonly();
export type QaCheckResult = z.infer<typeof qaCheckResultSchema>;
/** Something the browser noticed by itself. A blocked write makes a later failure unreliable. */
export const qaSignalSchema = z
    .strictObject({
        kind: z.enum(['page-error', 'server-error', 'write-blocked']),
        detail: text,
    })
    .readonly();
export type QaSignal = z.infer<typeof qaSignalSchema>;
export const qaPageSchema = z
    .strictObject({
        path: text,
        title: text,
        // Accessibility outline with roles, names, states and texts.
        outline: z.string().max(24_000),
        // False when the outline was cut.
        whole: z.boolean(),
        // Every signal since the visit began, in order.
        signals: z.array(qaSignalSchema).readonly(),
    })
    .readonly();
export type QaPage = z.infer<typeof qaPageSchema>;

const severitySchema = z.enum(['critical', 'major', 'minor']);
export type BugSeverity = z.infer<typeof severitySchema>;
/** What a model may answer in one turn. It proposes; code performs, checks and decides. */
export const qaMoveSchema = z.discriminatedUnion('kind', [
    z
        .strictObject({ kind: z.literal('act'), steps: z.array(qaStepSchema).min(1).max(6) })
        .readonly(),
    z
        .strictObject({
            kind: z.literal('conclude'),
            verdict: z.enum(['passed', 'failed', 'blocked']),
            // For `passed` all of them must hold. For `failed` at least one must not.
            checks: z.array(qaCheckSchema).max(6),
            title: text,
            expected: text,
            actual: text,
            severity: severitySchema,
            testLevel: testLevelSchema,
            testReason: text,
        })
        .readonly(),
]);
export type QaMove = z.infer<typeof qaMoveSchema>;
export type QaConclusion = Extract<QaMove, { kind: 'conclude' }>;
/** Second opinion by a separate call: does the document really ask for the failed check? */
export const qaReviewSchema = z.strictObject({ supported: z.boolean(), reason: text }).readonly();
export type QaReview = z.infer<typeof qaReviewSchema>;

/** One piece of QA work. */
export const charterSchema = z
    .strictObject({
        id: subjectIdSchema,
        kind: z.enum(['criterion', 'probe']),
        specId: featureIdSchema,
        title: text,
        start: screenPathSchema,
        role: id,
        given: lines,
        when: lines,
        expected: lines,
        risk: riskSchema,
        // Digest of the statement and the code. The result is valid only for these.
        digest: digestSchema,
    })
    .readonly();
export type Charter = z.infer<typeof charterSchema>;
export const bugSchema = z
    .strictObject({
        version: z.literal(1),
        id: bugIdSchema,
        // `needs-test`: no longer reproducible, but no test names the bug yet.
        status: z.enum(['open', 'needs-test', 'closed']),
        severity: severitySchema,
        title: text.min(1),
        specId: featureIdSchema,
        subjectId: subjectIdSchema,
        oracle: z.enum(['spec', 'page-error', 'server-error']),
        role: id,
        start: screenPathSchema,
        steps: z.array(qaStepSchema).readonly(),
        check: qaCheckSchema,
        expected: text,
        actual: text,
        testLevel: testLevelSchema,
        testReason: text,
        firstSeenAt: n,
        lastSeenAt: n,
        seen: n,
        reopened: n,
    })
    .readonly();
export type Bug = z.infer<typeof bugSchema>;
export const qaResultSchema = z.enum(['passed', 'bug', 'suspected', 'blocked', 'skipped']);
export type QaResult = z.infer<typeof qaResultSchema>;
export const qaOutcomeSchema = z
    .strictObject({
        // A subject, or the bug that was tried again.
        id: z.union([subjectIdSchema, bugIdSchema]),
        kind: z.enum(['criterion', 'probe', 'retest']),
        title: text,
        result: qaResultSchema,
        reason: text.nullable(),
        steps: z.array(qaStepSchema).readonly(),
        checks: z.array(qaCheckResultSchema).readonly(),
        bugIds: z.array(bugIdSchema).readonly(),
        // File name inside the folder of the run.
        capture: text.nullable(),
    })
    .readonly();
export type QaOutcome = z.infer<typeof qaOutcomeSchema>;
/** Results that remain valid between runs, one per subject. Kept in the project. */
export const qaLedgerSchema = z
    .strictObject({
        version: z.literal(1),
        entries: z
            .array(
                z
                    .strictObject({
                        id: subjectIdSchema,
                        result: z.enum(['passed', 'bug', 'suspected', 'blocked']),
                        digest: digestSchema,
                        at: n,
                    })
                    .readonly()
            )
            .readonly(),
    })
    .readonly();
export type QaLedger = z.infer<typeof qaLedgerSchema>;
export const gateSchema = z
    .strictObject({
        ready: z.boolean(),
        blockers: z
            .array(
                z
                    .strictObject({
                        kind: z.enum([
                            'spec-problem',
                            'missing-test',
                            'unverified',
                            'open-bug',
                            'untested-bug',
                        ]),
                        id: text,
                        message: text,
                    })
                    .readonly()
            )
            .readonly(),
        // Sentences that a writer should improve. They keep nothing from being finished.
        warnings: z.array(specProblemSchema).readonly(),
        counts: z
            .strictObject({
                specs: n,
                drafts: n,
                criteria: n,
                tested: n,
                verified: n,
                openBugs: n,
                closedBugs: n,
            })
            .readonly(),
    })
    .readonly();
export type QaGate = z.infer<typeof gateSchema>;
export const qaReportSchema = z
    .strictObject({
        version: z.literal(1),
        runId: id,
        origin: text,
        ai: z.boolean(),
        startedAt: n,
        finishedAt: n,
        // Null when all planned work was done.
        stopReason: z.enum(['TimeLimit', 'Cancelled', 'ModelUnavailable']).nullable(),
        outcomes: z.array(qaOutcomeSchema).readonly(),
        // Bugs that this run found or tried again.
        bugs: z.array(bugSchema).readonly(),
        gate: gateSchema,
    })
    .readonly();
export type QaReport = z.infer<typeof qaReportSchema>;

export const qaRequestSchema = z
    .strictObject({
        url: z.url({ protocol: /^https?$/u }).max(4096),
        project: text.default('.'),
        // Confirms that a target on another computer is a disposable test environment.
        isolated: z.boolean().default(false),
        // Without it only known bugs are tried again. No page content leaves this computer.
        ai: z.boolean().default(false),
        // Features, criteria, questions or bugs. Empty means everything that is due.
        only: lines.default([]),
        // Also repeats what a test or an earlier run has already proved.
        all: z.boolean().default(false),
        workers: z.int().min(1).max(4).default(2),
        maxTurns: z.int().min(1).max(40).default(12),
        maxSteps: z.int().min(1).max(100).default(30),
        maxDurationMs: z
            .int()
            .min(1000)
            .max(6 * 3_600_000)
            .default(1_800_000),
    })
    .readonly();
export type QaRequest = z.infer<typeof qaRequestSchema>;
