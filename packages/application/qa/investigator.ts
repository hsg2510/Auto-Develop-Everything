import type {
    Charter,
    QaCheck,
    QaCheckResult,
    QaConclusion,
    QaPage,
    QaSignal,
    QaStep,
    Spec,
} from '@ade/contracts';
import type { QaAdvisorPort, QaBrowserPort, QaPast, QaTurn } from '@ade/ports';
import { judge, QaBudget, unfoundedReason, type Judgement } from '@ade/quality';
import { isStuck } from './stuck.js';
import { uniqueToken } from './token.js';
import { reasonOf } from './wording.js';

/** What one visit found out about one charter. Nothing in it has been repeated yet. */
export interface Investigated {
    readonly charter: Charter;
    readonly judgement: Exclude<Judgement, { kind: 'rejected' }>;
    readonly conclusion: QaConclusion | undefined;
    readonly steps: readonly QaStep[];
    readonly checks: readonly QaCheckResult[];
    readonly signals: readonly QaSignal[];
    readonly capture: Uint8Array | undefined;
}
export interface InvestigatorOptions {
    readonly browser: () => QaBrowserPort;
    readonly advisor: QaAdvisorPort;
    readonly entry: string;
    readonly maxTurns: number;
    readonly maxSteps: number;
}
type Ending = Pick<Investigated, 'judgement' | 'conclusion' | 'checks'>;

/** What a model needs to know about a feature. File names and code stay here. */
export function outlineOf(spec: Spec): QaTurn['spec'] {
    const { title, purpose, exclusions, preconditions, fields } = spec;
    return { title, purpose, exclusions, preconditions, fields };
}
function without(kind: 'blocked' | 'suspected', reason: string): Ending {
    return { judgement: { kind, reason }, conclusion: undefined, checks: [] };
}

/** One visit: asks for steps, performs them, and measures what the answer claims. */
class Visit {
    readonly #history: QaPast[] = [];
    readonly #budget: QaBudget;
    #objection: string | undefined;
    // Still known when the page answers no more.
    #signals: readonly QaSignal[] = [];
    constructor(
        private readonly browser: QaBrowserPort,
        private readonly charter: Charter,
        private readonly spec: Spec,
        private readonly options: InvestigatorOptions
    ) {
        this.#budget = new QaBudget(options);
    }
    get steps(): readonly QaStep[] {
        return this.#history.filter((past) => past.result.status === 'done').map((p) => p.step);
    }
    async run(signal: AbortSignal): Promise<Ending> {
        try {
            return await this.#explore(signal);
        } catch (error) {
            if (!isStuck(error)) throw error;
            // Without a step nobody knows whether the service was there at all.
            return this.steps.length === 0
                ? without('blocked', reasonOf('page-unavailable'))
                : without('suspected', '조작한 뒤 화면이 응답하지 않습니다. 직접 확인하세요.');
        }
    }
    /** What the browser has noticed until the last look at the page. */
    get signals(): readonly QaSignal[] {
        return this.#signals;
    }
    async #explore(signal: AbortSignal): Promise<Ending> {
        const { start: path, role } = this.charter;
        const { entry } = this.options;
        const opened = await this.browser.open({ entry, path, role, unique: uniqueToken() });
        if (opened.status === 'failed') return without('blocked', reasonOf(opened.reason));
        while (this.#budget.takeTurn()) {
            signal.throwIfAborted();
            const ending = await this.#turn(await this.#read(), signal);
            if (ending) return ending;
        }
        // The last steps may have caused errors that nobody has read yet.
        await this.#read();
        return without('blocked', '정한 횟수 안에 결론을 내지 못했습니다.');
    }
    async #read(): Promise<QaPage> {
        const page = await this.browser.read();
        this.#signals = page.signals;
        return page;
    }
    async #turn(page: QaPage, signal: AbortSignal): Promise<Ending | undefined> {
        const { charter, spec } = this;
        const { turnsLeft, stepsLeft } = this.#budget;
        const objection = this.#objection;
        const move = await this.options.advisor.next(
            {
                charter,
                spec: outlineOf(spec),
                page,
                history: [...this.#history],
                turnsLeft,
                stepsLeft,
                ...(objection === undefined ? {} : { objection }),
            },
            signal
        );
        this.#objection = undefined;
        if (move.kind === 'conclude') return this.#conclude(move);
        await this.#perform(move.steps, signal);
        return undefined;
    }
    /** Later steps were chosen for the page that an earlier one should have produced. */
    async #perform(steps: readonly QaStep[], signal: AbortSignal): Promise<void> {
        for (const step of steps) {
            signal.throwIfAborted();
            if (!this.#budget.takeStep()) {
                this.#objection = 'No steps are left. Conclude now.';
                return;
            }
            const result = await this.browser.act(step);
            this.#history.push({ step, result });
            if (result.status === 'failed') return;
        }
    }
    async #conclude(conclusion: QaConclusion): Promise<Ending | undefined> {
        this.#objection = unfoundedReason(conclusion, this.charter, this.steps);
        if (this.#objection !== undefined) return undefined;
        const checks = await this.#measure(conclusion.checks);
        const { signals } = await this.#read();
        const judgement = judge(conclusion, checks, signals);
        if (judgement.kind !== 'rejected') return { judgement, conclusion, checks };
        this.#objection = judgement.objection;
        return undefined;
    }
    async #measure(checks: readonly QaCheck[]): Promise<readonly QaCheckResult[]> {
        const results: QaCheckResult[] = [];
        // One after the other, because a check may wait for the page.
        for (const check of checks) results.push({ check, held: await this.browser.holds(check) });
        return results;
    }
}

export class Investigator {
    constructor(private readonly options: InvestigatorOptions) {}
    async investigate(charter: Charter, spec: Spec, signal: AbortSignal): Promise<Investigated> {
        const browser = this.options.browser();
        try {
            const visit = new Visit(browser, charter, spec, this.options);
            const ending = await visit.run(signal);
            const { signals, steps } = visit;
            const seen = ending.judgement.kind === 'passed' ? undefined : await browser.capture();
            return { ...ending, charter, signals, steps, capture: seen };
        } finally {
            await browser.close();
        }
    }
}
