import { z } from 'zod';
import { providerSchema, type Provider } from './base.js';

/** One question to an AI whose answer has to fit a schema. */
export interface StructuredRequest {
    /** Sent as it is, up to 64 KiB. Tell the model yourself which parts of it are untrusted. */
    readonly input: string;
    /**
     * JSON schema of the answer, up to 64 KiB. The root is an object. Each object names all of its
     * `properties` in `required` and sets `additionalProperties: false`. Values are such objects or
     * strings, which may have an `enum`. Any other keyword is refused.
     */
    readonly schema: Readonly<Record<string, unknown>>;
    /** `claude` if omitted. No other provider is asked if this one fails. */
    readonly provider?: Provider;
    /** `low` if omitted. */
    readonly effort?: 'low' | 'medium';
    /** From 1 to 900,000. 120,000 if omitted. */
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
}

/** Whether the answer can be checked against `schema` is decided by whoever checks it. */
export const structuredRequestSchema = z.strictObject({
    input: z.string().regex(/\S/u),
    schema: z.record(z.string(), z.unknown()),
    provider: providerSchema.optional(),
    effort: z.enum(['low', 'medium']).default('low'),
    timeoutMs: z.int().min(1).max(900_000).default(120_000),
    signal: z.instanceof(AbortSignal).optional(),
});
