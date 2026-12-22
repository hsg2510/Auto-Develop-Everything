import type { LedgerChange, UIState, WorkerRecord } from '@ade/contracts';
import { StaleLeaseError, type RunJournal, type Work } from './journal.js';
import { experiment } from './frontier.js';
import type { Navigator, Outcome } from './navigator.js';
import { isMutation } from './scheduler.js';
import type { SessionDesk } from './sessions.js';
import type { Doubt, WriteDesk } from './writes.js';

export interface Desks {
    readonly sessions: SessionDesk;
    readonly writes: WriteDesk;
}
type Done = Extract<Outcome, { status: 'done' }>;
const MAX_LOSSES = 2;

/** Runs one leased task at a time in its own browser context. */
export class Worker {
    readonly #startedAt: number;
    readonly #roles = new Set<string>();
    readonly #losses = new Map<string, number>();
    #tasks = 0;
    #stale = 0;
    constructor(
        readonly id: string,
        readonly navigator: Navigator,
        private readonly journal: RunJournal,
        private readonly desks: Desks
    ) {
        this.#startedAt = journal.now;
    }
    get used(): boolean {
        return this.#tasks > 0;
    }
    /** A result without a current lease is dropped. Someone else already owns the task. */
    async perform(work: Work): Promise<void> {
        this.#tasks++;
        this.#roles.add(work.task.role);
        try {
            await (work.task.planId === undefined ? this.#explore(work) : this.#follow(work));
        } catch (error) {
            if (!(error instanceof StaleLeaseError)) throw error;
            this.#stale++;
            this.navigator.forget();
        }
        // After any other failure the run ends, and its next owner clears the claims.
        this.journal.release(work.lease);
    }
    async #explore(work: Work): Promise<void> {
        const { task, lease } = work;
        const blocked = await this.navigator.restore(task, lease);
        if (blocked) {
            await this.#conclude(work, blocked);
            return;
        }
        const state = this.navigator.position?.state;
        const { input } = task;
        const action = state?.observation.actions.find((a) => a.id === task.actionId);
        const extra =
            state && action && input && input.partition !== 'valid'
                ? (after: UIState, attempt: Done['attempt']) =>
                      experiment(this.journal, { state, action }, after, attempt)
                : undefined;
        // Only a request that was answered brings finished work back.
        const again = !input && this.journal.record.explored(task.actionId, task.stateId);
        const outcome = await this.navigator.act(task.actionId, {
            kind: again ? 'replay' : 'explore',
            settles: task.key,
            input,
            lease,
            extra,
        });
        await this.#conclude(work, outcome);
    }

    async #conclude(work: Work, outcome: Outcome): Promise<void> {
        const { task } = work;
        switch (outcome.status) {
            case 'done': {
                await this.#confirm(work, outcome);
                return;
            }
            case 'held': {
                if (!outcome.settled) await this.#settle(work, outcome.reason);
                return;
            }
            case 'lost': {
                if (!outcome.settled) await this.#settle(work, 'session-expired');
                await this.desks.sessions.lost(task.role, this.navigator.session);
                return;
            }
            case 'uncertain': {
                const settles = { taskKey: task.key };
                await this.#clarify(work, { ...outcome, settles });
            }
        }
    }
    /** Looks an unseen change up. That needs a session, but the change keeps its lane open. */
    async #clarify({ task, lease }: Work, doubt: Doubt): Promise<void> {
        const { sessions, writes } = this.desks;
        if (doubt.reason === 'session-expired') {
            await sessions.lost(task.role, this.navigator.session);
            await sessions.renew();
        }
        await writes.settle(this.navigator, doubt, lease);
    }
    async #confirm({ lease }: Work, { attempt, after }: Done): Promise<void> {
        if (isMutation(attempt.effect))
            await this.desks.writes.confirm(this.navigator, attempt, after.path, lease);
    }
    /** Stopping is not the task's fault, and an expired session may come back once. */
    async #settle({ task, lease }: Work, reason: string): Promise<void> {
        const losses = (this.#losses.get(task.key) ?? 0) + (reason === 'session-expired' ? 1 : 0);
        this.#losses.set(task.key, losses);
        const stopped = this.journal.stop(true) !== null;
        const again = stopped || (reason === 'session-expired' && losses < MAX_LOSSES);
        const settles = {
            taskKey: task.key,
            outcome: again ? 'requeued' : 'held',
            reason,
        } as const;
        await this.journal.commit('TaskSettled', [{ type: 'settled', settles }], lease);
    }

    /** Runs a scenario step by step. Whatever happens is recorded in the plan itself. */
    async #follow(work: Work): Promise<void> {
        const { task, lease } = work;
        const { plans } = this.journal.record.autonomy;
        const id = task.planId ?? '';
        this.journal.renew(lease);
        const begun: LedgerChange[] = [];
        if (plans.get(id).status === 'Running') plans.block(id, 'interrupted');
        begun.push({ type: 'plan', record: plans.start(id) });
        await this.journal.commit('PlanChanged', begun, lease);
        const blocked = await this.navigator.restore(task, lease);
        const changes: Done[] = [];
        const reason =
            blocked && !this.#startable(task)
                ? this.#reason(blocked)
                : await this.#steps(work, id, (done) => changes.push(done));
        if (reason !== undefined) await this.#block(work, id, reason);
        for (const done of changes) await this.#confirm(work, done);
    }
    /** The page may look different by now. A plan only needs its first control to be there. */
    #startable({ stateId, actionId }: Work['task']): boolean {
        const now = this.navigator.position?.state;
        const start = this.journal.record.states.get(stateId);
        return (
            now !== undefined &&
            now.template === start?.template &&
            now.role === start.role &&
            now.observation.actions.some((a) => a.id === actionId && !a.disabled)
        );
    }
    #reason(outcome: Outcome): string {
        return outcome.status === 'held' || outcome.status === 'uncertain'
            ? outcome.reason
            : 'session-expired';
    }
    async #steps(
        work: Work,
        id: string,
        changed: (done: Done) => void
    ): Promise<string | undefined> {
        const { task, lease } = work;
        const { plans } = this.journal.record.autonomy;
        const { steps, goal } = plans.get(id);
        for (const [index, step] of steps.entries()) {
            const last = index === steps.length - 1;
            const outcome = await this.navigator.act(step.actionId, {
                kind: this.#known(step.actionId, last) ? 'replay' : 'explore',
                tolerant: true,
                lease,
                goal,
                settles: last ? task.key : undefined,
                extra: () => this.#progress(id, index, last),
            });
            if (outcome.status === 'done') {
                if (isMutation(outcome.attempt.effect)) changed(outcome);
                continue;
            }
            if (outcome.status === 'lost')
                await this.desks.sessions.lost(task.role, this.navigator.session);
            if (outcome.status === 'uncertain') await this.#clarify(work, outcome);
            return this.#reason(outcome);
        }
        return undefined;
    }
    /** Only the final step counts as new on a screen where nobody has tried it yet. */
    #known(actionId: string, last: boolean): boolean {
        const here = last ? this.navigator.position?.state.id : undefined;
        return this.journal.record.explored(actionId, here);
    }
    #progress(id: string, index: number, last: boolean): readonly LedgerChange[] {
        const { plans } = this.journal.record.autonomy;
        // After a restart the first steps run again to rebuild the page.
        if (index >= plans.get(id).cursor) plans.advance(id);
        return [{ type: 'plan', record: last ? plans.complete(id) : plans.get(id) }];
    }
    async #block({ task, lease }: Work, id: string, reason: string): Promise<void> {
        const { plans } = this.journal.record.autonomy;
        this.journal.renew(lease);
        const settles = {
            taskKey: task.key,
            outcome: 'completed',
            reason: 'plan-blocked',
        } as const;
        const changes: LedgerChange[] = [
            { type: 'plan', record: plans.block(id, reason) },
            { type: 'settled', settles },
        ];
        await this.journal.commit('PlanChanged', changes, lease);
    }

    summary(stoppedAt: number | null): WorkerRecord {
        const own = this.journal.record.attempts().filter((a) => a.workerId === this.id);
        return {
            id: this.id,
            roles: [...this.#roles],
            tasks: this.#tasks,
            attempts: own.length,
            discoveries: own.filter((a) => a.status === 'Observed' && a.kind === 'explore').length,
            stale: this.#stale,
            startedAt: this.#startedAt,
            stoppedAt,
        };
    }
}
