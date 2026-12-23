import { analysisSchema } from '@ade/contracts';
import { z } from 'zod';

/**
 * Schema for `--output-schema`. Strict structured output wants every property to be
 * required and knows no defaults.
 */
export function strictSchema(schema: z.ZodType): Record<string, unknown> {
    return z.toJSONSchema(schema, {
        io: 'output',
        override: ({ jsonSchema }) => {
            delete jsonSchema.default;
        },
    });
}

/** Contract of the analysis. An unused role is returned as an empty result. */
export function wireSchema(): Record<string, unknown> {
    return strictSchema(analysisSchema);
}
