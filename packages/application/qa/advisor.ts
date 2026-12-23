import type { QaMove, QaReview } from '@ade/contracts';
import type { QaAdvisorPort, QaClaim, QaTurn } from '@ade/ports';

const PATIENCE = 3;
export class AdvisorUnavailable extends Error {
    constructor() {
        super('QA advisor unavailable');
    }
}
/** Asks a second time after a failure and stops asking a provider that keeps failing. */
export class PatientAdvisor implements QaAdvisorPort {
    #failures = 0;
    constructor(private readonly advisor: QaAdvisorPort) {}
    get unavailable(): boolean {
        return this.#failures >= PATIENCE;
    }
    next(turn: QaTurn, signal?: AbortSignal): Promise<QaMove> {
        return this.#ask(() => this.advisor.next(turn, signal), signal);
    }
    review(claim: QaClaim, signal?: AbortSignal): Promise<QaReview> {
        return this.#ask(() => this.advisor.review(claim, signal), signal);
    }
    async #ask<T>(question: () => Promise<T>, signal?: AbortSignal): Promise<T> {
        for (let attempt = 0; attempt < 2 && !this.unavailable; attempt++) {
            try {
                const answer = await question();
                this.#failures = 0;
                return answer;
            } catch {
                // An interrupted question says nothing about the provider.
                signal?.throwIfAborted();
                this.#failures++;
            }
        }
        throw new AdvisorUnavailable();
    }
}
