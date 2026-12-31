import type { QaMove, QaReview, Analysis } from '@ade/contracts';
import type { AnalysisInput, ModelProviderPort, QaAdvisorPort, QaClaim, QaTurn } from '@ade/ports';
import { analysisOf, analysisPrompt, wireSchema } from './analysis.js';
import { nextPrompt, reviewPrompt } from './qa-prompt.js';
import { moveOf, moveSchema, reviewOf, reviewSchema } from './qa-wire.js';
import type { Question } from './question.js';
import { confinable, ensureConfinement } from './sandbox.js';
import { SetupRequired } from './trouble.js';

/** One local model CLI. Every failure is reported by a bare code without any content. */
export abstract class ModelCli {
    protected constructor(private readonly code: 'CLAUDE' | 'CODEX') {}
    /** Rejects with `SetupRequired` if a run that starts now could not use the provider. */
    async ready(): Promise<void> {
        // Elsewhere each call fails, and the run goes on without a model.
        if (!confinable()) return;
        await ensureConfinement();
        await this.signedIn();
    }
    /** Rejects with `LoginRequired` if the login does not last for a run that starts now. */
    protected abstract signedIn(): Promise<void>;
    /** Asks the CLI. The caller has checked that it can be confined, but not the login. */
    protected abstract run(question: Question, signal: AbortSignal): Promise<string>;
    protected abstract answerOf(output: string): unknown;

    async ask<T>(
        question: Question,
        convert: (answer: unknown) => T,
        cancel?: AbortSignal
    ): Promise<T> {
        const output = await this.#call(question, cancel);
        try {
            return convert(this.answerOf(output));
        } catch {
            // The reason would quote what the model wrote.
            throw new Error(this.code + '_MALFORMED_RESPONSE');
        }
    }
    async #call(question: Question, cancel?: AbortSignal): Promise<string> {
        if (cancel?.aborted === true) throw new Error(this.code + '_CANCELLED');
        const deadline = AbortSignal.timeout(question.timeoutMs);
        const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
        try {
            // A login is of no use where nothing can be confined, so nobody is asked for one.
            await ensureConfinement(signal);
            return await this.run(question, signal);
        } catch (error) {
            if (error instanceof SetupRequired) throw error;
            if (deadline.aborted) throw new Error(this.code + '_TIMEOUT');
            if (signal.aborted) throw new Error(this.code + '_CANCELLED');
            throw new Error(this.code + '_UNAVAILABLE');
        }
    }
}

/** Asks a local CLI what the controls of an explored page are for. */
export class CliAnalyst implements ModelProviderPort {
    constructor(
        private readonly cli: ModelCli,
        private readonly timeoutMs: number
    ) {}
    ready(): Promise<void> {
        return this.cli.ready();
    }
    async propose(input: AnalysisInput, signal?: AbortSignal): Promise<Analysis> {
        const { timeoutMs } = this;
        const text = analysisPrompt(input);
        const question = { input: text, schema: wireSchema(), effort: 'low', timeoutMs } as const;
        return this.cli.ask(question, analysisOf, signal);
    }
}

/** Asks a local CLI for the next steps of a QA visit and for a second opinion. */
export class CliAdvisor implements QaAdvisorPort {
    constructor(
        private readonly cli: ModelCli,
        private readonly timeoutMs: number
    ) {}
    ready(): Promise<void> {
        return this.cli.ready();
    }
    async next(turn: QaTurn, signal?: AbortSignal): Promise<QaMove> {
        return this.cli.ask(this.#question(nextPrompt(turn), moveSchema()), moveOf, signal);
    }
    async review(claim: QaClaim, signal?: AbortSignal): Promise<QaReview> {
        return this.cli.ask(this.#question(reviewPrompt(claim), reviewSchema()), reviewOf, signal);
    }
    #question(input: string, schema: Record<string, unknown>): Question {
        return { input, schema, effort: 'medium', timeoutMs: this.timeoutMs };
    }
}
