import type { StructuredRequest } from '@ade/contracts';

export type StructuredQuestion = Required<
    Pick<StructuredRequest, 'input' | 'schema' | 'effort' | 'timeoutMs'>
>;
/** Resolves only with an answer that fits the schema of the question. */
export interface StructuredModelPort {
    ask(question: StructuredQuestion, signal?: AbortSignal): Promise<Record<string, unknown>>;
}
