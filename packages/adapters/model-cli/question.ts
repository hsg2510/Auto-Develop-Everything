/** Largest prompt that is sent and largest answer that is accepted. */
export const MAX_BYTES = 64 * 1024;

export interface Question {
    readonly input: string;
    /** Strict JSON schema of the answer. */
    readonly schema: Record<string, unknown>;
    readonly effort: 'low' | 'medium';
    readonly timeoutMs: number;
}
