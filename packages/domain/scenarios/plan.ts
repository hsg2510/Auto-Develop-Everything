import { planSchema, type PlanRecord } from '@ade/contracts';
import { sealed } from './snapshot.js';

type Status = PlanRecord['status'];
// A blocked plan may start again once its prerequisite was met.
const next: Readonly<Record<Status, readonly Status[]>> = {
    Planned: ['Running', 'Blocked', 'Abandoned'],
    Running: ['Completed', 'Blocked', 'Abandoned'],
    Blocked: ['Running', 'Abandoned'],
    Completed: [],
    Abandoned: [],
};

/** Ordered steps toward one goal. Each step is still checked by the policy on its own. */
export class ScenarioPlan {
    #record: PlanRecord;
    private constructor(record: PlanRecord) {
        this.#record = sealed(planSchema.parse(record));
        if (this.#record.steps.length === 0 || this.#record.cursor > this.#record.steps.length)
            throw new Error('Invalid plan steps');
    }
    static propose(record: PlanRecord): ScenarioPlan {
        if (record.status !== 'Planned' || record.cursor !== 0)
            throw new Error('A new plan must be unstarted');
        return new ScenarioPlan(record);
    }
    static restore(record: PlanRecord): ScenarioPlan {
        return new ScenarioPlan(record);
    }
    start(): PlanRecord {
        return this.#move('Running', null);
    }
    advance(): PlanRecord {
        const { status, cursor, steps } = this.#record;
        if (status !== 'Running' || cursor >= steps.length)
            throw new Error('Plan has no step to advance');
        return this.#replace({ ...this.#record, cursor: cursor + 1 });
    }
    /** Also settles the final step, so a caller need not advance past it first. */
    complete(): PlanRecord {
        const { cursor, steps } = this.#record;
        if (cursor < steps.length - 1) throw new Error('Plan has unfinished steps');
        return this.#move('Completed', null, steps.length);
    }
    block(reason: string): PlanRecord {
        return this.#stop('Blocked', reason);
    }
    abandon(reason: string): PlanRecord {
        return this.#stop('Abandoned', reason);
    }
    snapshot(): PlanRecord {
        return this.#record;
    }
    #stop(status: 'Blocked' | 'Abandoned', reason: string): PlanRecord {
        if (reason.trim() === '') throw new Error('A stopped plan needs a reason');
        return this.#move(status, reason);
    }
    #move(status: Status, reason: string | null, cursor = this.#record.cursor): PlanRecord {
        if (!next[this.#record.status].includes(status))
            throw new Error('Invalid plan transition ' + this.#record.status + ' → ' + status);
        return this.#replace({ ...this.#record, status, reason, cursor });
    }
    #replace(record: PlanRecord): PlanRecord {
        this.#record = sealed(planSchema.parse(record));
        return this.#record;
    }
}

export class PlanBook {
    readonly #plans = new Map<string, ScenarioPlan>();

    /** Returns only plans that were not known yet. */
    add(records: readonly PlanRecord[]): readonly PlanRecord[] {
        const added: PlanRecord[] = [];
        for (const record of records) {
            if (this.#plans.has(record.id)) continue;
            const plan = ScenarioPlan.propose(record);
            this.#plans.set(record.id, plan);
            added.push(plan.snapshot());
        }
        return added;
    }
    start(id: string): PlanRecord {
        return this.#find(id).start();
    }
    advance(id: string): PlanRecord {
        return this.#find(id).advance();
    }
    complete(id: string): PlanRecord {
        return this.#find(id).complete();
    }
    block(id: string, reason: string): PlanRecord {
        return this.#find(id).block(reason);
    }
    abandon(id: string, reason: string): PlanRecord {
        return this.#find(id).abandon(reason);
    }
    put(record: PlanRecord): void {
        this.#plans.set(record.id, ScenarioPlan.restore(record));
    }
    get(id: string): PlanRecord {
        return this.#find(id).snapshot();
    }
    planned(): readonly PlanRecord[] {
        return this.snapshot().filter((plan) => plan.status === 'Planned');
    }
    snapshot(): readonly PlanRecord[] {
        return [...this.#plans.values()].map((plan) => plan.snapshot());
    }
    #find(id: string): ScenarioPlan {
        const plan = this.#plans.get(id);
        if (!plan) throw new Error('Unknown plan');
        return plan;
    }
}
