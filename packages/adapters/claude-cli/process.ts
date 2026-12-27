import { confinable, execute, MAX_BYTES, ModelCli, type Question } from '@ade/model-cli';
import { z } from 'zod';
import { isolated } from './sandbox.js';
import { findToken } from './token.js';

const MODEL = 'sonnet';
const resultSchema = z.object({
    type: z.literal('result'),
    is_error: z.literal(false),
    structured_output: z.unknown().refine((value) => value !== undefined),
});

export function flags({ schema, effort }: Question): string[] {
    // Claude refuses a schema that names its dialect.
    const { $schema: _dialect, ...plain } = schema;
    return [
        '--print',
        '--safe-mode',
        '--tools',
        '',
        '--strict-mcp-config',
        '--no-session-persistence',
        '--model',
        MODEL,
        '--effort',
        effort,
        '--output-format',
        'json',
        '--json-schema',
        JSON.stringify(plain),
    ];
}

export class ClaudeCli extends ModelCli {
    constructor(private readonly folder: string) {
        super('CLAUDE');
    }
    async ready(): Promise<void> {
        if (confinable()) await findToken(this.folder);
    }
    protected async run(question: Question, signal: AbortSignal): Promise<string> {
        // Elsewhere the isolation refuses the call, whatever token there is.
        const token = confinable() ? await findToken(this.folder) : '';
        return isolated((launch) => {
            const args = [...launch.args, ...flags(question)];
            return execute({ ...launch, args }, question.input, signal);
        }, token);
    }
    protected answerOf(output: string): unknown {
        const printed: unknown = JSON.parse(output);
        const last: unknown = Array.isArray(printed) ? printed.at(-1) : printed;
        const { structured_output: answer } = resultSchema.parse(last);
        if (Buffer.byteLength(JSON.stringify(answer)) > MAX_BYTES) throw new Error('Too long');
        return answer;
    }
}
