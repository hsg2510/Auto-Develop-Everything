import {
    interventionSchema,
    type Affected,
    type InterventionRecord,
    type InterventionStatus,
    type Location,
} from '@ade/contracts';
import { deepFreeze } from './freeze.js';

export type InterventionInput = Omit<
    InterventionRecord,
    'status' | 'createdAt' | 'updatedAt' | 'history'
>;
type Entry = InterventionRecord['history'][number];
type Actor = Entry['actor'];
type Moves = Readonly<Partial<Record<InterventionStatus, Actor>>>;

/** Who may move a request where. Only a verifier leads to Resolved. */
const table: Readonly<Record<InterventionStatus, Moves>> = {
    // A check may also start without the user, e.g. after a stored session became valid again.
    Waiting: { Submitted: 'user', Rechecking: 'verifier', Deferred: 'user', Cancelled: 'user' },
    Submitted: { Rechecking: 'verifier', Deferred: 'user', Cancelled: 'user' },
    Rechecking: { Resolved: 'verifier', Waiting: 'verifier', Cancelled: 'user' },
    Deferred: { Submitted: 'user', Rechecking: 'verifier', Cancelled: 'user' },
    // The same condition can break again later, e.g. an expired session.
    Resolved: { Waiting: 'agent' },
    Cancelled: {},
};

function checkHistory({ history, status, createdAt }: InterventionRecord): void {
    const [first, ...rest] = history;
    let valid =
        first?.from === null &&
        first.to === 'Waiting' &&
        first.actor === 'agent' &&
        first.at === createdAt;
    let current: InterventionStatus = 'Waiting';
    for (const { from, to, actor } of rest) {
        valid &&= from === current && table[from][to] === actor;
        current = to;
    }
    if (!valid || current !== status) throw new Error('Invalid request history');
}

/** One question to the user. Their answer is a claim until a verifier has checked it. */
export class Intervention {
    #record: InterventionRecord;

    private constructor(record: InterventionRecord) {
        this.#record = deepFreeze(record);
    }

    static request(input: InterventionInput, now: number): Intervention {
        const status = 'Waiting';
        const history = [{ at: now, from: null, to: status, actor: 'agent', note: input.reason }];
        return new Intervention(
            interventionSchema.parse({
                ...input,
                affected: merge([], input.affected),
                status,
                createdAt: now,
                updatedAt: now,
                history,
            })
        );
    }

    static restore(record: unknown): Intervention {
        const saved = interventionSchema.parse(record);
        checkHistory(saved);
        return new Intervention(saved);
    }

    get open(): boolean {
        return this.#record.status !== 'Resolved' && this.#record.status !== 'Cancelled';
    }

    snapshot(): InterventionRecord {
        return this.#record;
    }

    submit(now: number, note = ''): void {
        this.#move('Submitted', now, note);
    }

    recheck(now: number): void {
        this.#move('Rechecking', now, this.#record.recheck);
    }

    resolve(now: number, basis: string): void {
        if (basis.trim() === '') throw new Error('Expected a verification basis');
        this.#move('Resolved', now, basis);
    }

    reject(now: number, reason: string): void {
        if (this.#record.status !== 'Rechecking') throw new Error('Invalid request transition');
        this.#move('Waiting', now, reason);
    }

    defer(now: number, note = ''): void {
        this.#move('Deferred', now, note);
    }

    cancel(now: number, note = ''): void {
        this.#move('Cancelled', now, note);
    }

    /** Asks again after a verified condition stopped holding. */
    reopen(now: number, reason: string): void {
        if (this.#record.status !== 'Resolved') throw new Error('Invalid request transition');
        this.#move('Waiting', now, reason);
    }

    affect(entries: readonly Affected[], now: number): void {
        const affected = merge(this.#record.affected, entries);
        if (affected.length > this.#record.affected.length)
            this.#update({ affected, updatedAt: now });
    }

    #move(to: InterventionStatus, at: number, note: string): void {
        const { status: from, history } = this.#record;
        const actor = table[from][to];
        if (actor === undefined) throw new Error('Invalid request transition');
        const entry: Entry = { at, from, to, actor, note: note.slice(0, 4096) };
        this.#update({ status: to, updatedAt: at, history: [...history, entry] });
    }

    #update(change: Partial<InterventionRecord>): void {
        this.#record = deepFreeze(interventionSchema.parse({ ...this.#record, ...change }));
    }
}

function merge(known: readonly Affected[], added: readonly Affected[]): readonly Affected[] {
    const entries = new Map<string, Affected>();
    for (const { stateId, actionId } of [...known, ...added])
        entries.set(JSON.stringify([stateId, actionId]), { stateId, actionId });
    return [...entries.values()];
}

/** Holds one request per service, environment, account and condition. */
export class InterventionQueue {
    readonly #items = new Map<string, Intervention>();
    readonly #keys = new Map<string, string>();

    /** `created` is true whenever the user has to be asked: a new request or a reopened one. */
    raise(input: InterventionInput, now: number): { record: InterventionRecord; created: boolean } {
        const known = this.#keys.get(input.key);
        if (known === undefined) {
            if (this.#items.has(input.id)) throw new Error('Duplicate request');
            const item = Intervention.request(input, now);
            this.#add(item);
            return { record: item.snapshot(), created: true };
        }
        const item = this.get(known);
        item.affect(input.affected, now);
        const created = item.snapshot().status === 'Resolved';
        if (created) item.reopen(now, input.reason);
        return { record: item.snapshot(), created };
    }

    get(id: string): Intervention {
        const item = this.#items.get(id);
        if (!item) throw new Error('Unknown request');
        return item;
    }

    put(record: InterventionRecord): void {
        const { id, key } = record;
        const current = this.#items.get(id)?.snapshot();
        if ((this.#keys.get(key) ?? id) !== id || (current !== undefined && current.key !== key))
            throw new Error('Duplicate request');
        const item = Intervention.restore(record);
        // A live commit puts back what the caller just changed. Keep that instance.
        if (JSON.stringify(item.snapshot()) !== JSON.stringify(current)) this.#add(item);
    }

    open(): readonly InterventionRecord[] {
        return [...this.#items.values()].filter((i) => i.open).map((i) => i.snapshot());
    }

    /** The screen on which the user agreed to use this control, which pays. */
    agreed(actionId: string): Location | undefined {
        for (const { status, condition } of this.snapshot())
            if (condition.type === 'payment' && condition.actionId === actionId)
                return status === 'Resolved' ? condition.location : undefined;
        return undefined;
    }

    snapshot(): readonly InterventionRecord[] {
        return [...this.#items.values()].map((item) => item.snapshot());
    }

    #add(item: Intervention): void {
        const { id, key } = item.snapshot();
        this.#items.set(id, item);
        this.#keys.set(key, id);
    }
}
