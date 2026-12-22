import { resourceSchema, type CleanupStatus, type ResourceRecord } from '@ade/contracts';
import { sealed } from './snapshot.js';

export type ResourceInput = Omit<ResourceRecord, 'cleanup'>;

// Cleaned, Blocked, Unconfirmed and Skipped stay put: only a person may decide what
// happens to a record that was changed by someone else or could not be found again.
const next: Readonly<Record<CleanupStatus, readonly CleanupStatus[]>> = {
    Pending: ['InProgress', 'Failed', 'Unconfirmed', 'Blocked', 'Skipped'],
    InProgress: ['InProgress', 'Cleaned', 'Failed', 'Unconfirmed', 'Blocked'],
    Failed: ['InProgress', 'Failed', 'Unconfirmed', 'Blocked'],
    Cleaned: [],
    Unconfirmed: [],
    Blocked: [],
    Skipped: [],
};

/** A record that the agent created, together with the proof and its cleanup progress. */
export class OwnedResource {
    #record: ResourceRecord;
    private constructor(record: ResourceRecord) {
        this.#record = sealed(resourceSchema.parse(record));
    }
    static register(input: ResourceInput): OwnedResource {
        if (input.evidenceIds.length === 0) throw new Error('Ownership needs evidence');
        const cleanup = {
            status: 'Pending' as const,
            reason: null,
            attemptIds: [],
            updatedAt: input.createdAt,
        };
        return new OwnedResource({ ...input, cleanup });
    }
    static restore(record: ResourceRecord): OwnedResource {
        return new OwnedResource(record);
    }
    /** Cleanup may still be started, now or after a retry. */
    get removable(): boolean {
        return next[this.#record.cleanup.status].includes('InProgress');
    }
    /** False once it is removed, or when the service never kept it. */
    get present(): boolean {
        const { status, reason } = this.#record.cleanup;
        return status !== 'Cleaned' && reason !== 'not-persisted';
    }
    /** The same record can look different on another screen, so both are kept together. */
    observe(appearance: string, location = this.#record.location): ResourceRecord {
        if (!this.present) throw new Error('Record is already cleaned');
        return this.#replace({ ...this.#record, appearance, location });
    }
    begin(attemptId: string, now: number): ResourceRecord {
        return this.#move('InProgress', null, now, attemptId);
    }
    cleaned(now: number): ResourceRecord {
        return this.#move('Cleaned', null, now);
    }
    /** Leaves the record in place for the stated reason. */
    leave(
        status: Exclude<CleanupStatus, 'Pending' | 'InProgress' | 'Cleaned'>,
        reason: string,
        now: number
    ): ResourceRecord {
        if (reason.trim() === '') throw new Error('Cleanup needs a reason');
        return this.#move(status, reason, now);
    }
    snapshot(): ResourceRecord {
        return this.#record;
    }
    #move(
        status: CleanupStatus,
        reason: string | null,
        now: number,
        attemptId?: string
    ): ResourceRecord {
        const { cleanup } = this.#record;
        if (!next[cleanup.status].includes(status))
            throw new Error('Invalid cleanup transition ' + cleanup.status + ' → ' + status);
        const added = attemptId === undefined ? [] : [attemptId];
        const attemptIds = [...new Set([...cleanup.attemptIds, ...added])];
        return this.#replace({
            ...this.#record,
            cleanup: { status, reason, attemptIds, updatedAt: now },
        });
    }
    #replace(record: ResourceRecord): ResourceRecord {
        this.#record = sealed(resourceSchema.parse(record));
        return this.#record;
    }
}

/** Records created by this run. Satisfies the ownership view of the execution policy. */
export class ResourceLedger {
    readonly #items = new Map<string, OwnedResource>();

    register(input: ResourceInput): ResourceRecord {
        const taken = this.snapshot().some(
            (r) => r.id === input.id || r.marker === input.marker || r.attemptId === input.attemptId
        );
        if (taken) throw new Error('Record is already registered');
        if (input.dependsOn.some((id) => !this.#items.has(id)))
            throw new Error('Unknown parent record');
        const item = OwnedResource.register(input);
        this.#items.set(input.id, item);
        return item.snapshot();
    }
    owns(marker: string): boolean {
        return this.markers().includes(marker);
    }
    /** Markers of records that should still exist, in creation order. */
    markers(): readonly string[] {
        return [...this.#items.values()]
            .filter((item) => item.present)
            .map((item) => item.snapshot().marker);
    }
    byMarker(marker: string): ResourceRecord | undefined {
        return this.snapshot().find((record) => record.marker === marker);
    }
    observe(id: string, appearance: string, location?: ResourceRecord['location']): ResourceRecord {
        return this.#get(id).observe(appearance, location);
    }
    /** Records that keep this one in place because they are not cleaned yet. */
    blockers(id: string): readonly ResourceRecord[] {
        return [...this.#items.values()]
            .filter((item) => item.present && item.snapshot().dependsOn.includes(id))
            .map((item) => item.snapshot());
    }
    /** Newest dependents first. A parent is left out once a dependent can no longer go. */
    cleanupOrder(): readonly ResourceRecord[] {
        const order = new Map<string, ResourceRecord>();
        const visit = (id: string, trail: readonly string[]): boolean => {
            if (order.has(id)) return true;
            const item = this.#get(id);
            if (!item.removable || trail.includes(id)) return false;
            const reachable = this.blockers(id).toReversed();
            const free = reachable.map((child) => visit(child.id, [...trail, id]));
            if (free.includes(false)) return false;
            order.set(id, item.snapshot());
            return true;
        };
        for (const id of [...this.#items.keys()].toReversed()) visit(id, []);
        return [...order.values()];
    }
    begin(id: string, attemptId: string, now: number): ResourceRecord {
        const item = this.#get(id);
        if (this.blockers(id).length > 0) throw new Error('Dependent records remain');
        return item.begin(attemptId, now);
    }
    cleaned(id: string, now: number): ResourceRecord {
        return this.#get(id).cleaned(now);
    }
    failed(id: string, reason: string, now: number): ResourceRecord {
        return this.#get(id).leave('Failed', reason, now);
    }
    unconfirmed(id: string, reason: string, now: number): ResourceRecord {
        return this.#get(id).leave('Unconfirmed', reason, now);
    }
    block(id: string, reason: string, now: number): ResourceRecord {
        return this.#get(id).leave('Blocked', reason, now);
    }
    skip(id: string, reason: string, now: number): ResourceRecord {
        return this.#get(id).leave('Skipped', reason, now);
    }
    put(record: ResourceRecord): void {
        this.#items.set(record.id, OwnedResource.restore(record));
    }
    snapshot(): readonly ResourceRecord[] {
        return [...this.#items.values()].map((item) => item.snapshot());
    }
    #get(id: string): OwnedResource {
        const item = this.#items.get(id);
        if (!item) throw new Error('Unknown record');
        return item;
    }
}
