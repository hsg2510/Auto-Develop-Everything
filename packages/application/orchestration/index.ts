import { randomUUID } from 'node:crypto';
import {
    observationSchema,
    type Attempt,
    type Observation,
    type UIState,
    type StopReason,
} from '@ade/contracts';
import { ExplorationAction, Service } from '@ade/exploration';
import { CommandExecutor } from './command.js';
import { RunJournal, type Plan, type Runtime } from './journal.js';
import type { Task, Step } from './scheduler.js';
export type { Plan, Runtime } from './journal.js';

interface Position {
    readonly state: UIState;
    readonly path: readonly Step[];
}
const mutations = new Set(['create', 'update', 'delete']);

export class ExplorationOrchestrator {
    readonly #journal: RunJournal;
    readonly #commands: CommandExecutor;
    readonly #service: Service;
    readonly #writes = new Set<string>();
    #position: Position | undefined;
    #freeze = false;
    constructor(
        private readonly plan: Plan,
        private readonly runtime: Runtime
    ) {
        this.#journal = new RunJournal(plan, runtime);
        this.#service = new Service(plan.scope);
        this.#commands = new CommandExecutor(runtime.browser, runtime.clock, this.#journal.policy);
    }
    async execute(): Promise<void> {
        if (!this.#service.contains(this.plan.url)) throw new Error('Scope mismatch');
        await this.#journal.commit('RunStarted');
        try {
            const opened = await this.open('seed');
            const reason = opened ? await this.loop() : (this.#journal.stop() ?? 'Failed');
            this.runtime.run.finish(reason);
            await this.#journal.commit('RunFinished');
        } finally {
            await this.runtime.browser.close();
        }
    }
    private async loop(): Promise<StopReason> {
        const { scheduler } = this.#journal;
        while (this.#journal.stop() === null) {
            const task = scheduler.next(this.#position?.state.id);
            if (!task) return scheduler.pending().length > 0 ? 'Waiting' : 'Exhausted';
            const reason = await this.advance(task);
            if (reason === undefined) scheduler.completed(task);
            else scheduler.hold({ stateId: task.stateId, actionId: task.actionId, reason });
        }
        return this.#journal.stop() ?? 'Failed';
    }
    private async advance(task: Task): Promise<string | undefined> {
        if (!(await this.restore(task))) return 'restore-unavailable';
        return this.act(task.stateId, task.actionId, 'explore');
    }
    private async restore(task: Task): Promise<boolean> {
        if (this.#position?.state.id === task.stateId) return true;
        if (task.path.some((s) => mutations.has(s.effect))) return false;
        if (!(await this.open('restore'))) return false;
        for (const step of task.path) {
            if ((await this.act(step.from, step.actionId, 'replay')) !== undefined) return false;
            if (this.#position?.state.id !== step.to) return false;
        }
        return this.#position?.state.id === task.stateId;
    }
    private async open(kind: 'seed' | 'restore'): Promise<boolean> {
        const attempt: Attempt = {
            kind,
            id: 'a-' + randomUUID(),
            from: null,
            actionId: 'seed',
            featureId: null,
            effect: 'read',
            startedAt: this.runtime.clock.now(),
            status: 'Dispatching',
            reason: null,
            evidenceIds: [],
        };
        if (!this.#journal.reserve(attempt)) return false;
        this.#position = undefined;
        const result = await this.#commands.open(attempt, () =>
            this.runtime.browser.open(this.plan.url, this.plan.scope)
        );
        if (result.status !== 'sent') {
            await this.#journal.failed(attempt, 'Unknown', result.reason);
            return false;
        }
        return (await this.observeResult(attempt)) === undefined;
    }
    private async observe(): Promise<Observation | undefined> {
        try {
            const observation = observationSchema.parse(await this.runtime.browser.observe());
            if (this.#service.contains(observation.url)) return observation;
        } catch {
            this.#journal.warn('observation-failed');
        }
        return undefined;
    }
    private async act(
        stateId: string,
        actionId: string,
        kind: 'explore' | 'replay'
    ): Promise<string | undefined> {
        const position = this.#position;
        if (position?.state.id !== stateId) return 'state-mismatch';
        const o = await this.observe();
        if (!o || this.#journal.states.identify(o) !== stateId) {
            this.#position = o
                ? { state: await this.#journal.replan(o, position.path), path: position.path }
                : undefined;
            return 'state-changed';
        }
        const before = { ...position.state, observation: o };
        const action = ExplorationAction.bind(actionId, before);
        const decision = this.#journal.policy.evaluate(action, o);
        if (decision.kind !== 'Allow') return decision.reason;
        if (
            mutations.has(decision.effect) &&
            (kind === 'replay' || this.#freeze || this.#writes.has(actionId))
        )
            return 'write-guard';
        const attempt = this.intent(kind, stateId, actionId, decision.effect);
        return this.dispatch(attempt, { state: before, path: position.path }, action);
    }
    private intent(
        kind: 'explore' | 'replay',
        stateId: string,
        actionId: string,
        effect: Attempt['effect']
    ): Attempt {
        return {
            kind,
            actionId,
            from: stateId,
            id: 'a-' + randomUUID(),
            featureId: this.#journal.map.featureId(stateId, actionId),
            effect,
            status: 'Dispatching',
            reason: null,
            startedAt: this.runtime.clock.now(),
            evidenceIds: [],
        };
    }
    private async dispatch(
        attempt: Attempt,
        position: Position,
        action: import('@ade/contracts').ActionSpec
    ): Promise<string | undefined> {
        const before = position.state;
        if (!this.#journal.reserve(attempt)) return 'budget';
        if (mutations.has(attempt.effect)) this.#writes.add(attempt.actionId);
        const result = await this.#commands.dispatchOnce(attempt, before, action);
        if (result.status === 'sent')
            return this.observeResult(attempt, { state: before, path: position.path });
        return this.fail(
            attempt,
            result.status === 'unknown' ? 'Unknown' : 'Rejected',
            result.reason
        );
    }
    private async fail(
        attempt: Attempt,
        status: 'Rejected' | 'Unknown',
        reason: string
    ): Promise<string> {
        this.#position = undefined;
        if (status === 'Unknown' && mutations.has(attempt.effect)) this.#freeze = true;
        await this.#journal.failed(attempt, status, reason);
        return reason;
    }
    private async observeResult(attempt: Attempt, before?: Position): Promise<string | undefined> {
        const o = await this.observe();
        if (!o) return this.fail(attempt, 'Unknown', 'observation-failed');
        const { actionId, effect } = attempt;
        const to = this.#journal.states.identify(o);
        const path = before
            ? [...before.path, { actionId, from: before.state.id, to, effect }]
            : [];
        const state = await this.#journal.observed(attempt, before?.state, o, path);
        this.#position = { state, path: before?.state.id === to ? before.path : path };
        return undefined;
    }
}
