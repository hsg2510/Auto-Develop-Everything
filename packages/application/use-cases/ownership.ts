import type { Fence, OwnerIdentity, RunControl, RunOverview, RunRef, Clock } from '@ade/ports';

const LEASE_MS = 10_000;
const HEARTBEAT_MS = 3000;

/** Makes sure that at most one process advances a run, and that a dead one can be replaced. */
export class RunOwnership {
    constructor(
        private readonly control: RunControl,
        private readonly owner: OwnerIdentity,
        private readonly clock: Clock
    ) {}
    /** The first commit of a new run stores this claim. */
    first(): Fence {
        return { ownerId: this.owner.id, epoch: 1 };
    }
    live({ owner }: RunOverview): boolean {
        return owner !== null && owner.leaseUntil > this.clock.now() && !this.owner.gone(owner.id);
    }
    acquire(run: RunOverview): Fence {
        const { owner, serviceId, runId } = run;
        const now = this.clock.now();
        const evict = owner !== null && this.owner.gone(owner.id) ? { evict: owner.id } : {};
        const claim = { ownerId: this.owner.id, now, leaseUntil: now + LEASE_MS, ...evict };
        return this.control.acquire({ serviceId, runId }, claim);
    }
    /** Keeps the claim fresh while the work runs and gives it up afterwards. */
    async guard(
        ref: RunRef,
        fence: Fence,
        signal: AbortSignal,
        work: (signal: AbortSignal) => Promise<void>
    ): Promise<void> {
        const lost = new AbortController();
        let until = this.clock.now() + LEASE_MS;
        const timer = setInterval(() => {
            const next = this.clock.now() + LEASE_MS;
            try {
                this.control.renew(ref, fence, next);
                until = next;
            } catch {
                // Every write checks the claim as well, so a takeover cannot be overwritten.
                // A busy database is no takeover, so the claim is tried again until it lapses.
                if (this.clock.now() >= until) lost.abort();
            }
        }, HEARTBEAT_MS);
        try {
            await work(AbortSignal.any([signal, lost.signal]));
        } finally {
            clearInterval(timer);
            this.#release(ref, fence);
        }
    }
    // A claim that cannot be given up expires by itself. It must not hide why the work ended.
    #release(ref: RunRef, fence: Fence): void {
        try {
            this.control.relinquish(ref, fence);
        } catch {
            return;
        }
    }
}
