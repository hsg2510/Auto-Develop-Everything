import { z } from 'zod';
import { agentDigestSchema, agentPlaceSchema, agentRunSchema } from './qa-agent.js';
import { lines, text } from './base.js';

export const adeVersionSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/u);
/** Which archive a project trusts. Fields of the project itself stay as they are. */
export const adePinSchema = z
    .looseObject({
        version: adeVersionSchema,
        sha256: z.string().regex(/^[a-f\d]{64}$/iu),
        // Name or path of the archive. Relative to the project.
        file: text.min(1).optional(),
        url: text.nullish(),
        search: z.union([text, lines]).nullish(),
        // The launcher decides which registry it accepts.
        registry: text.nullish(),
    })
    .readonly();
export type AdePin = z.infer<typeof adePinSchema>;
/** Starts the service of the project. It prints `{"url": "…"}` once it is ready. */
export const appCommandSchema = z
    .strictObject({
        command: z.array(text.min(1)).min(1).max(50).readonly(),
        timeoutMs: z.int().min(1000).max(900_000).default(120_000),
    })
    .readonly();
export type AppCommand = z.infer<typeof appCommandSchema>;
/** `.ade/config.json` */
export const projectConfigSchema = z
    .looseObject({ ade: adePinSchema, node: text.optional(), app: appCommandSchema.optional() })
    .readonly();
export type ProjectConfig = z.infer<typeof projectConfigSchema>;

/** What is known about the originals of an agent. Older or newer programs refuse other versions. */
export const originStateSchema = z
    .strictObject({
        version: z.literal(1),
        // The originals from which the draft was made.
        base: agentDigestSchema.nullable(),
        // Everything that has ever been an original. Only this may be overwritten.
        known: z.array(agentDigestSchema).readonly(),
    })
    .readonly();
export type OriginState = z.infer<typeof originStateSchema>;

export const setupRequestSchema = z
    .strictObject({
        ...agentPlaceSchema.unwrap().shape,
        archive: text.min(1).optional(),
        // An exact version in the registry of the company. Takes the place of the archive.
        registryVersion: adeVersionSchema.optional(),
        // An agent folder whose checks become the originals.
        from: text.min(1).optional(),
        replace: z.boolean().default(false),
        install: z.boolean().default(true),
    })
    .readonly();
export type SetupRequest = z.infer<typeof setupRequestSchema>;
export const projectRunSchema = z
    .strictObject({
        ...agentRunSchema.unwrap().shape,
        // Without it the command of the project tells the address.
        url: agentRunSchema.unwrap().shape.url.optional(),
    })
    .readonly();
export type ProjectRun = z.infer<typeof projectRunSchema>;

/** Offline pages have an explicit local document and ordinary browser test. */
export const htmlRouteSchema = z
    .string()
    .max(1024)
    .regex(/^\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.html?$/iu);
const relativeFile = z
    .string()
    .min(1)
    .max(1024)
    .regex(/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/u);
const offlineScreenSchema = z
    .strictObject({
        id: text.min(1),
        route: htmlRouteSchema,
        document: relativeFile.regex(/\.html?$/iu),
        test: relativeFile,
    })
    .readonly();
export const onboardingSchema = z
    .strictObject({
        version: z.literal(1),
        offlineScreens: z.array(offlineScreenSchema).readonly(),
    })
    .readonly();
export type OfflineScreen = z.infer<typeof offlineScreenSchema>;
