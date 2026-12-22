import { requirementSchema, type ActionSpec, type RequirementRecord } from '@ade/contracts';
import type { UIState } from '@ade/contracts';
import { formsOf, labelOf, regions, statesFor, usable } from './controls.js';
import { isApprovalSubject, requirementKey, type RequirementSignal } from './notice.js';
import { compare, sealed } from './snapshot.js';
import { creation, entityOf, sameSubject } from './wording.js';

type Status = RequirementRecord['status'];
const next: Readonly<Record<Status, readonly Status[]>> = {
    Open: ['Satisfied', 'Requested', 'Unsatisfiable'],
    Requested: ['Satisfied', 'Unsatisfiable'],
    Satisfied: [],
    Unsatisfiable: [],
};

/** Data or an approval that has to exist before a control can be used. */
export class DataRequirement {
    #record: RequirementRecord;
    private constructor(record: RequirementRecord) {
        this.#record = sealed(requirementSchema.parse(record));
    }
    static raise(signal: RequirementSignal, id: string): DataRequirement {
        const { role, stateId, actionId, subject, basis, evidenceIds } = signal;
        return new DataRequirement({
            id,
            role,
            stateId,
            actionId,
            subject,
            basis,
            evidenceIds,
            status: 'Open',
            source: null,
            resourceId: null,
            requestId: null,
        });
    }
    static restore(record: RequirementRecord): DataRequirement {
        return new DataRequirement(record);
    }
    satisfy(
        source: NonNullable<RequirementRecord['source']>,
        resourceId: string | null
    ): RequirementRecord {
        if (source === 'synthetic' && resourceId === null)
            throw new Error('Synthetic data needs its record');
        return this.#move('Satisfied', { source, resourceId });
    }
    /** Asking again with the same request is harmless, a second request is not. */
    request(requestId: string): RequirementRecord {
        const { status, requestId: current } = this.#record;
        if (status === 'Requested' && current === requestId) return this.#record;
        return this.#move('Requested', { requestId });
    }
    giveUp(): RequirementRecord {
        return this.#move('Unsatisfiable', {});
    }
    get settled(): boolean {
        return next[this.#record.status].length === 0;
    }
    snapshot(): RequirementRecord {
        return this.#record;
    }
    #move(
        status: Status,
        patch: Partial<Pick<RequirementRecord, 'source' | 'resourceId' | 'requestId'>>
    ): RequirementRecord {
        if (!next[this.#record.status].includes(status))
            throw new Error(
                'Invalid requirement transition ' + this.#record.status + ' → ' + status
            );
        this.#record = sealed(requirementSchema.parse({ ...this.#record, ...patch, status }));
        return this.#record;
    }
}

export class RequirementBook {
    readonly #items = new Map<string, DataRequirement>();
    readonly #keys = new Map<string, string>();

    /** An already known requirement is returned as it is, whatever its status. */
    raise(
        signal: RequirementSignal,
        id: string
    ): { readonly record: RequirementRecord; readonly created: boolean } {
        const known = this.#keys.get(requirementKey(signal));
        if (known !== undefined) return { record: this.#get(known).snapshot(), created: false };
        if (this.#items.has(id)) throw new Error('Requirement ID is already used');
        const item = DataRequirement.raise(signal, id);
        this.#store(item);
        return { record: item.snapshot(), created: true };
    }
    satisfy(
        id: string,
        source: NonNullable<RequirementRecord['source']>,
        resourceId: string | null
    ): RequirementRecord {
        return this.#get(id).satisfy(source, resourceId);
    }
    request(id: string, requestId: string): RequirementRecord {
        return this.#get(id).request(requestId);
    }
    giveUp(id: string): RequirementRecord {
        return this.#get(id).giveUp();
    }
    put(record: RequirementRecord): void {
        this.#store(DataRequirement.restore(record));
    }
    /** Not settled yet: still open or waiting for the user. */
    open(): readonly RequirementRecord[] {
        return [...this.#items.values()]
            .filter((item) => !item.settled)
            .map((item) => item.snapshot());
    }
    snapshot(): readonly RequirementRecord[] {
        return [...this.#items.values()].map((item) => item.snapshot());
    }
    #store(item: DataRequirement): void {
        const record = item.snapshot();
        this.#items.set(record.id, item);
        this.#keys.set(requirementKey(record), record.id);
    }
    #get(id: string): DataRequirement {
        const item = this.#items.get(id);
        if (!item) throw new Error('Unknown requirement');
        return item;
    }
}

/** Only another person can satisfy these. Creating data does not help. */
export function isApproval(record: Pick<RequirementRecord, 'subject'>): boolean {
    return isApprovalSubject(record.subject);
}

// Lower is better. A label that names the subject beats a section or page heading.
function supplierRank(action: ActionSpec, state: UIState, subject: string): number | undefined {
    const created = creation(action.name);
    if (!created) return;
    if (created.subject !== undefined) return sameSubject(created.subject, subject) ? 0 : undefined;
    const labels = regions(action.context)
        .map((region) => labelOf(region))
        .filter((label) => label !== '');
    const nearest = labels.at(-1);
    const label = nearest ?? state.observation.headings[0];
    if (label === undefined || !sameSubject(entityOf(label) ?? label, subject)) return;
    return nearest === undefined ? 2 : 1;
}
interface Supplier {
    readonly stateId: string;
    readonly actionId: string;
    readonly order: readonly number[];
}
function suppliersIn(state: UIState, subject: string, home: string): readonly Supplier[] {
    const submits = new Set(
        formsOf(state).flatMap((group) => group.submits.map((action) => action.id))
    );
    return state.observation.actions.flatMap((action) => {
        if (action.kind !== 'click' || action.disabled || !usable(action)) return [];
        const rank = supplierRank(action, state, subject);
        if (rank === undefined) return [];
        // The control that opens a form comes before the submit inside it.
        const order = [
            submits.has(action.id) ? 1 : 0,
            rank,
            state.id === home ? 0 : 1,
            state.path.length,
        ];
        return [{ stateId: state.id, actionId: action.id, order }];
    });
}
/** An available control that creates the missing record, in the same session role. */
export function supplierFor(
    record: RequirementRecord,
    states: readonly UIState[]
): { readonly stateId: string; readonly actionId: string } | undefined {
    if (isApproval(record)) return;
    const [best] = statesFor(record.role, states)
        .filter((state) => state.observation.stable)
        .flatMap((state) => suppliersIn(state, record.subject, record.stateId))
        .toSorted((a, b) => compare(a.order, b.order));
    return best && { stateId: best.stateId, actionId: best.actionId };
}
