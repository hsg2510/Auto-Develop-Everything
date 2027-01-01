import { randomUUID } from 'node:crypto';
import type {
    AgentOutcome,
    AgentReport,
    AgentRun,
    CheckCard,
    RegisteredCheck,
    Registration,
} from '@ade/contracts';
import type { AgentReceipt } from '@ade/ports';
import { inParallel } from '@ade/qa';
import { basisOf, freshnessOf, verdictOf } from '@ade/quality';
import type { AgentDependencies } from './dependencies.js';
import type { Prover, Settled } from './prover.js';
import type { Proving } from './validator.js';
import { cardsOf, ProjectView } from './view.js';

type Part = Partial<
    Pick<AgentOutcome, 'reason' | 'violations' | 'signals' | 'renewed' | 'capture'>
>;
function outcomeOf(card: CheckCard, result: AgentOutcome['result'], part: Part = {}): AgentOutcome {
    const { id: check, title, covers } = card;
    const empty = { reason: null, violations: [], signals: [], renewed: false, capture: null };
    return { check, title, covers, result, ...empty, ...part };
}
function selected(
    { checks }: Registration,
    view: ProjectView,
    only: readonly string[]
): readonly RegisteredCheck[] {
    if (only.length === 0) return checks;
    const names = ({ card }: RegisteredCheck): readonly string[] => [
        card.id,
        ...card.covers,
        ...view.specs
            .filter(({ criteria, probes }) =>
                [...criteria, ...probes].some(({ id }) => card.covers.includes(id))
            )
            .map(({ id }) => id),
    ];
    const known = new Set(checks.flatMap((check) => names(check)));
    // A misspelled ID must not look like a run in which everything was fine.
    if (only.some((id) => !known.has(id))) throw new Error('Unknown QA subject');
    return checks.filter((check) => names(check).some((name) => only.includes(name)));
}

function conclusionOf(
    registration: Registration,
    view: ProjectView,
    outcomes: readonly AgentOutcome[],
    e2e = false
): Pick<AgentReport, 'agent' | 'partial' | 'coverage' | 'verdict'> {
    const coverage = view.coverage(cardsOf(registration), registration.manifest, e2e);
    const partial = outcomes.length < registration.checks.length;
    const verdict = verdictOf(outcomes, coverage, partial);
    return { agent: registration.id, partial, coverage, verdict };
}

export interface RunLimits {
    readonly cancel: AbortSignal | undefined;
    readonly deadline: AbortSignal;
}
/** Uses the registered checks as they are. No model takes part in it. */
export class AgentRunner {
    constructor(
        private readonly deps: AgentDependencies,
        private readonly request: AgentRun
    ) {}
    async run(origin: string, proving: Proving, limits: RunLimits): Promise<AgentReceipt> {
        const { store, host, clock } = this.deps;
        const { request } = this;
        const registration = await store.current(request);
        if (!registration) throw new Error('QA agent missing');
        await host.ready();
        const sealed = await store.open(request, registration);
        const view = await ProjectView.load(this.deps, request.project, cardsOf(registration));
        const chosen = selected(registration, view, request.only);
        const runId = 'qa-agent-' + randomUUID();
        const startedAt = clock.now();
        const done = await this.#work(chosen, view, proving(sealed.folder), { runId, limits });
        const outcomes = chosen.map(({ card }) => done.get(card.id) ?? outcomeOf(card, 'skipped'));
        await this.#renew(registration, view, outcomes);
        const stopReason = stopOf(limits);
        const times = { startedAt, finishedAt: clock.now() };
        const about = { version: 1, runId, origin, ...times, stopReason, outcomes } as const;
        const report = { ...about, ...conclusionOf(registration, view, outcomes, request.e2e) };
        return { report, files: await store.publish(request, report) };
    }

    async #work(
        checks: readonly RegisteredCheck[],
        view: ProjectView,
        prover: Prover,
        { runId, limits }: { readonly runId: string; readonly limits: RunLimits }
    ): Promise<ReadonlyMap<string, AgentOutcome>> {
        const done = new Map<string, AgentOutcome>();
        const stopped = () => stopOf(limits) !== null;
        await inParallel(checks, this.request.workers, async (check) => {
            if (stopped()) return;
            const outcome = await this.#check(check, view, prover, runId);
            // What was cut off in the middle has no result.
            if (stopped() && outcome.result !== 'passed') return;
            done.set(check.card.id, outcome);
            this.deps.observe?.({ kind: 'checked', check: check.card.id, result: outcome.result });
        });
        return done;
    }
    async #check(
        check: RegisteredCheck,
        view: ProjectView,
        prover: Prover,
        runId: string
    ): Promise<AgentOutcome> {
        const { card } = check;
        const freshness = freshnessOf(check, view.specs, view.files);
        if (freshness === 'rewrite' || freshness === 'remove')
            return outcomeOf(card, 'stale', {
                reason: `명세가 바뀌었습니다. 다시 작성할 조건: ${card.covers.join(', ')}`,
            });
        const settled = await prover.settle(card);
        if (settled.status !== 'passed') return this.#troubled(card, settled, runId);
        const { signals } = settled.visit;
        if (freshness === 'fresh') return outcomeOf(card, 'passed', { signals });
        const blind = await prover.blindSpots(card);
        return blind.length === 0
            ? outcomeOf(card, 'passed', { signals, renewed: true })
            : outcomeOf(card, 'unverified', { signals, reason: blind.join(' ') });
    }
    async #troubled(
        card: CheckCard,
        settled: Exclude<Settled, { status: 'passed' }>,
        runId: string
    ): Promise<AgentOutcome> {
        if (settled.status === 'blocked')
            return outcomeOf(card, 'blocked', { reason: settled.reason });
        const { violations, signals, capture: data } = settled.visit;
        const capture = data
            ? await this.deps.store.capture(this.request, runId, card.id, data)
            : null;
        const found = { violations, signals, capture };
        return settled.status === 'failed'
            ? outcomeOf(card, 'failed', found)
            : outcomeOf(card, 'unverified', {
                  ...found,
                  reason: '새 브라우저에서는 위반이 다시 나타나지 않았습니다. 결과가 일정하지 않습니다.',
              });
    }
    /** Remembers the code for which the checks have been proven again. */
    async #renew(
        registration: Registration,
        view: ProjectView,
        outcomes: readonly AgentOutcome[]
    ): Promise<void> {
        const renewed = new Set(
            outcomes.filter((outcome) => outcome.renewed).map(({ check }) => check)
        );
        const { store, clock } = this.deps;
        // Another command may have registered a new version in the meantime.
        const now = renewed.size === 0 ? undefined : await store.current(this.request);
        if (now?.id !== registration.id) return;
        await store.register(this.request, {
            ...now,
            checks: now.checks.map((check): RegisteredCheck => {
                if (!renewed.has(check.card.id)) return check;
                const basis = basisOf(check.card, view.specs, view.files);
                return { ...check, basis, proof: 'proven', provenAt: clock.now() };
            }),
        });
    }
}
function stopOf({ cancel, deadline }: RunLimits): AgentReport['stopReason'] {
    if (cancel?.aborted === true) return 'Cancelled';
    return deadline.aborted ? 'TimeLimit' : null;
}
