import type { StructuredModelPort, StructuredQuestion } from '@ade/ports';
import { z } from 'zod';
import type { ModelCli } from './cli.js';
import { MAX_BYTES } from './question.js';

interface TextSchema {
    readonly type: 'string';
    readonly enum?: readonly string[] | undefined;
}
interface ObjectSchema {
    readonly type: 'object';
    readonly properties: Readonly<Record<string, AnswerSchema>>;
    readonly required: readonly string[];
    readonly additionalProperties: false;
}
type AnswerSchema = TextSchema | ObjectSchema;

const textSchema = z.strictObject({
    type: z.literal('string'),
    enum: z
        .array(z.string())
        .min(1)
        .refine((values) => new Set(values).size === values.length)
        .optional(),
});
// Codex knows no optional properties, so an answer has all of them with either provider.
const objectSchema: z.ZodType<ObjectSchema> = z
    .strictObject({
        type: z.literal('object'),
        properties: z.record(
            z.string(),
            z.lazy(() => z.union([textSchema, objectSchema]))
        ),
        required: z.array(z.string()),
        additionalProperties: z.literal(false),
    })
    .refine(({ properties, required }) => {
        const names = Object.keys(properties);
        return names.length === required.length && names.every((name) => required.includes(name));
    });

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function matches(schema: AnswerSchema, value: unknown): boolean {
    if (schema.type === 'string')
        return typeof value === 'string' && (schema.enum?.includes(value) ?? true);
    if (!isRecord(value)) return false;
    const entries = Object.entries(schema.properties);
    return (
        Object.keys(value).length === entries.length &&
        entries.every(([name, part]) => Object.hasOwn(value, name) && matches(part, value[name]))
    );
}
function textOf(schema: StructuredQuestion['schema']): string {
    try {
        return JSON.stringify(schema);
    } catch {
        throw new Error('UNSUPPORTED_ANSWER_SCHEMA');
    }
}
function limit(text: string): void {
    if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('MODEL_INPUT_TOO_LARGE');
}
/** A copy, so the schema that is sent is still the one that checks the answer. */
function supported(text: string): ObjectSchema {
    try {
        return objectSchema.parse(JSON.parse(text));
    } catch {
        // The reason would quote the schema.
        throw new Error('UNSUPPORTED_ANSWER_SCHEMA');
    }
}

/** Asks a local CLI for an answer in a form that the caller has chosen. */
export class CliStructured implements StructuredModelPort {
    constructor(private readonly cli: ModelCli) {}
    async ask(
        question: StructuredQuestion,
        signal?: AbortSignal
    ): Promise<Record<string, unknown>> {
        const text = textOf(question.schema);
        limit(question.input);
        limit(text);
        const schema = supported(text);
        const convert = (answer: unknown) => {
            if (!isRecord(answer) || !matches(schema, answer)) throw new Error('Other form');
            return answer;
        };
        return this.cli.ask({ ...question, schema: { ...schema } }, convert, signal);
    }
}
