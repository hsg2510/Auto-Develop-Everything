import type { QaMove, QaReview } from '@ade/contracts';
import type { QaAdvisorPort, QaClaim, QaTurn } from '@ade/ports';
import { nextPrompt, reviewPrompt } from './qa-prompt.js';
import { moveSchema, parseMove, parseReview, reviewSchema } from './qa-wire.js';
import { runCodex } from './process.js';

/** Asks the local Codex CLI for the next steps of a QA visit and for a second opinion. */
export class CodexQaAdvisor implements QaAdvisorPort {
    constructor(private readonly timeoutMs = 120_000) {}

    async next(turn: QaTurn, signal?: AbortSignal): Promise<QaMove> {
        return parseMove(await this.ask(nextPrompt(turn), moveSchema(), signal));
    }

    async review(claim: QaClaim, signal?: AbortSignal): Promise<QaReview> {
        return parseReview(await this.ask(reviewPrompt(claim), reviewSchema(), signal));
    }

    private ask(
        input: string,
        schema: Record<string, unknown>,
        signal?: AbortSignal
    ): Promise<string> {
        return runCodex({ input, schema, effort: 'medium', timeoutMs: this.timeoutMs }, signal);
    }
}
