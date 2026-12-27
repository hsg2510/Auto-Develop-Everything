import type { Bug, Charter, QaOutcome, QaReport, QaRequest, Spec } from '@ade/contracts';
import type { QaBrowserPort, QaEvent } from '@ade/ports';
import { planCharters, planRetests } from '@ade/quality';
import type { PatientAdvisor } from './advisor.js';
import { AdvisorUnavailable } from './advisor.js';
import type { Desk } from './desk.js';
import { Investigator, type Investigated } from './investigator.js';
import { inParallel } from './parallel.js';
import { Replayer, type Replay } from './replay.js';
import { Verifier } from './verifier.js';
import { reasonOf } from './wording.js';

export interface SessionParts {
    readonly request: QaRequest;
    readonly desk: Desk;
    readonly advisor: PatientAdvisor;
    readonly browser: () => QaBrowserPort;
    readonly observe: (event: QaEvent) => void;
}
export interface Interruption {
    readonly cancel: AbortSignal | undefined;
    readonly deadline: AbortSignal;
}
type StopReason = QaReport['stopReason'];

/** Whether something did not stay as it was. Any other visit at the same time can cause that. */
function compared({ judgement }: Investigated): boolean {
    return judgement.kind === 'failed' && judgement.check.kind === 'same';
}

/** Retries known bugs, investigates what is due side by side, and confirms failures one by one. */
export class QaSession {
    readonly #replayer: Replayer;
    readonly #investigator: Investigator;
    readonly #verifier: Verifier;
    readonly #specs: ReadonlyMap<string, Spec>;
    // Charters without an outcome yet, and what is known about them so far.
    readonly #open = new Map<string, Charter>();
    readonly #found = new Map<string, Investigated>();
    // Bugs whose recorded steps no longer work, by the subject that must be looked at instead.
    readonly #broken = new Map<string, Bug[]>();
    constructor(private readonly parts: SessionParts) {
        const { request, desk, advisor, browser } = parts;
        const { url: entry, maxTurns, maxSteps } = request;
        this.#replayer = new Replayer(browser, entry);
        this.#investigator = new Investigator({ browser, advisor, entry, maxTurns, maxSteps });
        this.#verifier = new Verifier(this.#replayer, advisor, desk);
        this.#specs = new Map(desk.state.specs.map((spec) => [spec.id, spec]));
    }
    /** Fails before any work when the selection names something unknown. */
    plan(): Readonly<{ retests: readonly Bug[]; charters: readonly Charter[] }> {
        const { desk, request, observe } = this.parts;
        const retests = planRetests(desk.state, request);
        const charters = planCharters(desk.state, request);
        observe({ kind: 'planned', charters: charters.length, retests: retests.length });
        return { retests, charters };
    }
    async run(retests: readonly Bug[], { cancel, deadline }: Interruption): Promise<StopReason> {
        const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
        try {
            await this.#retest(retests, signal);
            for (const charter of this.#due()) this.#open.set(charter.id, charter);
            if (this.parts.request.ai) await this.#investigate(signal);
        } catch (error) {
            if (!signal.aborted) throw error;
        }
        await this.#close(signal.aborted);
        if (signal.aborted) return cancel?.aborted === true ? 'Cancelled' : 'TimeLimit';
        return this.parts.advisor.unavailable ? 'ModelUnavailable' : null;
    }

    async #retest(bugs: readonly Bug[], signal: AbortSignal): Promise<void> {
        for (const bug of bugs) {
            signal.throwIfAborted();
            this.parts.observe({ kind: 'started', id: bug.id });
            this.#record(await this.#again(bug));
        }
    }
    async #again(bug: Bug): Promise<QaOutcome> {
        const { desk } = this.parts;
        const replay = await this.#twice(bug);
        const { id, title, steps, check } = bug;
        const base = { id, kind: 'retest', title, steps, bugIds: [id], capture: null } as const;
        if (replay.status === 'broken') {
            const others = this.#broken.get(bug.subjectId) ?? [];
            this.#broken.set(bug.subjectId, [...others, bug]);
            const reason = '기록한 재현 절차를 끝까지 할 수 없습니다. ' + reasonOf(replay.reason);
            return { ...base, result: 'blocked', reason, checks: [] };
        }
        const reproduced = replay.status === 'reproduced';
        const shown = reproduced ? replay.capture : undefined;
        const settled = await desk.settle(id, reproduced, shown);
        const checks = [{ check, held: !reproduced }];
        if (reproduced) return { ...base, result: 'bug', reason: '아직 재현됩니다.', checks };
        const missing = '재현되지 않습니다. 제목에 버그 ID를 넣은 테스트를 추가하면 닫힙니다.';
        return {
            ...base,
            result: 'passed',
            reason: settled.status === 'closed' ? null : missing,
            checks,
        };
    }
    /** One lucky visit is not enough to call a bug fixed. */
    async #twice(bug: Bug): Promise<Replay> {
        const first = await this.#replayer.replay(bug);
        return first.status === 'held' ? this.#replayer.replay(bug) : first;
    }

    #due(): readonly Charter[] {
        const { desk, request } = this.parts;
        const { state } = desk;
        const planned = planCharters(state, request);
        const subjects = [...this.#broken.keys()].filter((id) => this.#visitable(id));
        if (subjects.length === 0) return planned;
        // The open bug would hide the subject, although only a new look can settle that bug.
        const again = planCharters({ ...state, bugs: [] }, { only: subjects, all: true });
        return [...new Map([...again, ...planned].map((item) => [item.id, item])).values()];
    }
    /** A later version of the documents may have dropped the subject of an old bug. */
    #visitable(subjectId: string): boolean {
        return [...this.#specs.values()].some(
            ({ status, route, criteria, probes }) =>
                status === 'ready' &&
                route !== null &&
                [...criteria, ...probes].some(({ id }) => id === subjectId)
        );
    }
    async #investigate(signal: AbortSignal): Promise<void> {
        const charters = [...this.#open.values()];
        const company = this.parts.request.workers > 1 && charters.length > 1;
        await inParallel(charters, this.parts.request.workers, async (charter) => {
            signal.throwIfAborted();
            if (this.parts.advisor.unavailable) return;
            this.parts.observe({ kind: 'started', id: charter.id });
            try {
                await this.#look(charter, signal);
            } catch (error) {
                // The charter stays open and is reported as skipped.
                if (!(error instanceof AdvisorUnavailable)) throw error;
            }
        });
        // Visits side by side change shared data. A failure counts only without company.
        for (const found of this.#found.values()) {
            signal.throwIfAborted();
            const outcome = await this.#settle(found, signal);
            const disturbed = company && outcome.bugIds.length === 0 && compared(found);
            const alone = disturbed ? await this.#lookAlone(found.charter, signal) : undefined;
            await this.#conclude(found.charter, alone ?? outcome);
        }
    }
    #settle(found: Investigated, signal: AbortSignal): Promise<QaOutcome> {
        return this.#verifier.doubtful(found)
            ? this.#verifier.verify(found, this.#specOf(found.charter), signal)
            : this.#verifier.outcome(found);
    }
    /** Undefined when the model does not answer, so that the first outcome remains. */
    async #lookAlone(charter: Charter, signal: AbortSignal): Promise<QaOutcome | undefined> {
        try {
            const spec = this.#specOf(charter);
            const found = await this.#investigator.investigate(charter, spec, signal);
            return await this.#settle(found, signal);
        } catch (error) {
            if (!(error instanceof AdvisorUnavailable)) throw error;
            return undefined;
        }
    }
    async #look(charter: Charter, signal: AbortSignal): Promise<void> {
        const spec = this.#specOf(charter);
        const found = await this.#investigator.investigate(charter, spec, signal);
        for (const item of found.signals)
            this.parts.observe({ kind: 'signal', id: charter.id, signal: item });
        if (this.#verifier.doubtful(found)) this.#found.set(charter.id, found);
        else await this.#conclude(charter, await this.#verifier.outcome(found));
    }
    async #conclude(charter: Charter, outcome: QaOutcome): Promise<void> {
        this.#open.delete(charter.id);
        this.#found.delete(charter.id);
        this.parts.desk.conclude(charter, outcome);
        this.#announce(outcome);
        if (outcome.result !== 'passed') return;
        const bugs = this.#broken.get(charter.id) ?? [];
        for (const bug of bugs) await this.parts.desk.settle(bug.id, false);
    }
    /** Nothing that was planned may disappear from the report. */
    async #close(interrupted: boolean): Promise<void> {
        const pause = interrupted
            ? '실행이 끝나기 전에 멈춰 확인하지 않았습니다.'
            : 'AI가 답하지 않아 확인하지 않았습니다.';
        const reason = this.parts.request.ai
            ? pause
            : 'AI를 켜지 않아 확인하지 않았습니다. --ai를 붙이면 확인합니다.';
        for (const charter of this.#open.values()) {
            const found = this.#found.get(charter.id);
            const outcome = found
                ? await this.#verifier.unconfirmed(found)
                : this.#verifier.skipped(charter, reason);
            await this.#conclude(charter, outcome);
        }
    }
    #record(outcome: QaOutcome): void {
        this.parts.desk.record(outcome);
        this.#announce(outcome);
    }
    #announce({ id, result }: QaOutcome): void {
        this.parts.observe({ kind: 'finished', id, result });
    }
    #specOf({ specId }: Charter): Spec {
        const spec = this.#specs.get(specId);
        if (!spec) throw new Error('Charter without a document');
        return spec;
    }
}
