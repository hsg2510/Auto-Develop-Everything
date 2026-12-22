import { analysisSchema } from '@ade/contracts';
import { z } from 'zod';

/**
 * Schema for `--output-schema`. Strict structured output wants every property to be
 * required and knows no defaults, so an unused role is returned as an empty result.
 */
export function wireSchema(): Record<string, unknown> {
    return z.toJSONSchema(analysisSchema, {
        io: 'output',
        override: ({ jsonSchema }) => {
            delete jsonSchema.default;
        },
    });
}
