import { z } from 'zod';
import { id, lines, n, text } from './base.js';
import { agentDigestSchema, checkIdSchema } from './qa-agent.js';
import { qaStepSchema, screenPathSchema, subjectIdSchema } from './qa.js';

/** Judged in every exploration, whatever the project asks for. */
export const builtInInvariants = ['page-error', 'server-error'] as const;
const builtIn: ReadonlySet<string> = new Set(builtInInvariants);
function distinct(names: readonly string[]): boolean {
    return new Set(names).size === names.length;
}

const stepKinds = [
    'open',
    'reload',
    'back',
    'click',
    'double-click',
    'hover',
    'fill',
    'select',
    'press',
    'resize',
] as const;

const invariantSchema = z
    .strictObject({
        id: checkIdSchema.refine((name) => !builtIn.has(name)),
        title: text.min(1),
        // Where the project documents it.
        criterion: subjectIdSchema.optional(),
    })
    .readonly();
export type Invariant = z.infer<typeof invariantSchema>;
/** What `.ade/browser-qa/index.mjs` declares. Its functions never leave the sandbox. */
export const browserQaCardSchema = z
    .strictObject({
        version: z.literal(1),
        starts: z.array(screenPathSchema).min(1).max(20).readonly(),
        // ADE refuses everything that the project does not name here.
        allow: z
            .strictObject({
                steps: z.array(z.enum(stepKinds)).min(1).readonly(),
                paths: z.array(screenPathSchema).min(1).max(50).readonly(),
            })
            .readonly(),
        role: id.default('guest'),
        invariants: z
            .array(invariantSchema)
            .min(1)
            .max(100)
            .refine((all) => distinct(all.map((item) => item.id)), 'duplicate id')
            .readonly(),
    })
    .readonly();
export type BrowserQaCard = z.infer<typeof browserQaCardSchema>;

/** What the project has read from the page. `screen` names the state in the history. */
export const screenStateSchema = z
    .object({ screen: z.string().trim().min(1).max(200) })
    .catchall(z.json())
    .readonly();
export type ScreenState = z.infer<typeof screenStateSchema>;
export const exploreActionSchema = z
    .strictObject({
        // The same action has the same name in every run.
        id: z.string().trim().min(1).max(200),
        title: text.min(1).optional(),
        steps: z.array(qaStepSchema).min(1).max(10).readonly(),
    })
    .readonly();
export type ExploreAction = z.infer<typeof exploreActionSchema>;
export const exploreActionsSchema = z
    .array(exploreActionSchema)
    .max(500)
    .refine((all) => distinct(all.map((item) => item.id)), 'duplicate id')
    .readonly();
/** A control in the accessibility outline of the page. */
export interface BrowserQaControl {
    readonly role: string;
    readonly name: string;
    readonly disabled: boolean;
}
export interface BrowserQaScene {
    readonly state: ScreenState;
    readonly controls: readonly BrowserQaControl[];
    /** What ADE itself would try. */
    readonly suggested: readonly ExploreAction[];
}
/** `before` and `action` are null for the first screen of a visit. */
export interface BrowserQaTransition {
    readonly before: ScreenState | null;
    readonly action: ExploreAction | null;
    readonly after: ScreenState;
}
export const breachSchema = z
    .strictObject({ invariant: checkIdSchema, expected: text.min(1), actual: text })
    .readonly();
export type Breach = z.infer<typeof breachSchema>;

/** How often earlier runs have tried what. Holds digests, because a CI keeps the file. */
export const exploreHistorySchema = z
    .strictObject({
        version: z.literal(1),
        tries: z
            .array(z.strictObject({ key: agentDigestSchema, count: n.positive() }).readonly())
            .max(20_000)
            .readonly(),
    })
    .readonly();
export type ExploreHistory = z.infer<typeof exploreHistorySchema>;

export const exploreFindingSchema = z
    .strictObject({
        id,
        invariant: checkIdSchema,
        title: text,
        criterion: subjectIdSchema.nullable(),
        // `suspected`: a fresh browser did not show it again, or nobody could find out.
        status: z.enum(['reproduced', 'suspected']),
        reason: text.nullable(),
        start: screenPathSchema,
        // Everything that leads there from the start. Empty when opening the screen is enough.
        actions: z.array(exploreActionSchema).readonly(),
        expected: text,
        actual: text,
        // File name inside the folder of the run.
        capture: text.nullable(),
    })
    .readonly();
export type ExploreFinding = z.infer<typeof exploreFindingSchema>;
export const exploreReportSchema = z
    .strictObject({
        version: z.literal(1),
        runId: id,
        origin: text,
        seed: n,
        startedAt: n,
        finishedAt: n,
        verdict: z.enum(['passed', 'failed', 'incomplete']),
        // Null when nothing was left to try.
        stopReason: z
            .enum(['TimeLimit', 'StepLimit', 'FindingLimit', 'ProblemLimit', 'Cancelled'])
            .nullable(),
        visits: n,
        performed: n,
        // Candidates that could not be carried out, such as a covered button.
        unavailable: n,
        screens: z
            .array(z.strictObject({ screen: text, tried: n, untried: n }).readonly())
            .readonly(),
        findings: z.array(exploreFindingSchema).readonly(),
        // What kept the run from reading or judging a screen.
        problems: lines,
    })
    .readonly();
export type ExploreReport = z.infer<typeof exploreReportSchema>;

export const browserQaRequestSchema = z
    .strictObject({
        url: z.url({ protocol: /^https?$/u }).max(4096),
        project: text.default('.'),
        // Confirms that a target on another computer is a disposable test environment.
        isolated: z.boolean().default(false),
        // Actions of the exploration. Trying a failure again is not counted.
        maxSteps: z.int().min(1).max(10_000).default(100),
        maxDurationMs: z
            .int()
            .min(1000)
            .max(6 * 3_600_000)
            .default(300_000),
        seed: n.max(0xff_ff_ff_ff).optional(),
        // Whether to read and write what earlier runs have tried.
        history: z.boolean().default(true),
    })
    .readonly();
export type BrowserQaRequest = z.infer<typeof browserQaRequestSchema>;
