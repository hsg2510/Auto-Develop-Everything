import { leaseSchema, type Lease } from '@ade/contracts';

/**
 * Exclusive claims on tasks and resources. An overdue lease keeps blocking until `expire`
 * returns it, so the owner of the queue always sees which work was abandoned.
 */
export class LeaseBook {
    readonly #leases = new Map<string, Lease>();
    readonly #ttlMs: number;
    #epoch: number;

    constructor(ttlMs: number, epoch = 0) {
        if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new RangeError('Invalid lease time');
        if (!Number.isSafeInteger(epoch) || epoch < 0) throw new RangeError('Invalid epoch');
        this.#ttlMs = ttlMs;
        this.#epoch = epoch;
    }

    /** Last generation handed out. Save it so that a restored run never reuses one. */
    get epoch(): number {
        return this.#epoch;
    }

    available(taskKey: string, resources: readonly string[]): boolean {
        if (this.#leases.has(taskKey)) return false;
        return ![...this.#leases.values()].some((held) =>
            held.resources.some((resource) => resources.includes(resource))
        );
    }

    grant(
        input: { taskKey: string; workerId: string; resources: readonly string[] },
        now: number
    ): Lease | undefined {
        const { taskKey, workerId, resources } = input;
        if (!this.available(taskKey, resources)) return undefined;
        const lease = leaseSchema.parse({
            taskKey,
            workerId,
            epoch: this.#epoch + 1,
            grantedAt: now,
            leaseUntil: now + this.#ttlMs,
            resources: [...new Set(resources)],
        });
        this.#epoch = lease.epoch;
        this.#leases.set(taskKey, lease);
        return lease;
    }

    renew(lease: Lease, now: number): Lease {
        const held = this.#require(lease, now);
        const leaseUntil = Math.max(held.leaseUntil, now + this.#ttlMs);
        const renewed = leaseSchema.parse({ ...held, leaseUntil });
        this.#leases.set(held.taskKey, renewed);
        return renewed;
    }

    current(lease: Lease, now: number): boolean {
        return this.#find(lease, now) !== undefined;
    }

    settle(lease: Lease, now: number): void {
        this.#leases.delete(this.#require(lease, now).taskKey);
    }

    expire(now: number): readonly Lease[] {
        const overdue = this.active().filter((lease) => now >= lease.leaseUntil);
        for (const { taskKey } of overdue) this.#leases.delete(taskKey);
        return overdue;
    }

    active(): readonly Lease[] {
        return [...this.#leases.values()];
    }

    // The caller's copy may predate a renewal, so only its identity counts.
    #find({ taskKey, workerId, epoch }: Lease, now: number): Lease | undefined {
        const held = this.#leases.get(taskKey);
        const same = held?.workerId === workerId && held.epoch === epoch;
        return same && now < held.leaseUntil ? held : undefined;
    }

    #require(lease: Lease, now: number): Lease {
        const held = this.#find(lease, now);
        if (!held) throw new Error('Stale lease');
        return held;
    }
}
