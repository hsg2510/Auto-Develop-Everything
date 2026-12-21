import type { Claim, Evidence, Level } from '@ade/contracts';

/** An exploration map is scoped to one service and one observed run. */
export class EvidenceSet {
    readonly #ids: Set<string>;
    readonly runId: string;

    constructor(serviceId: string, runId: string | undefined, evidence: readonly Evidence[]) {
        const owner = runId ?? evidence[0]?.runId;
        if (owner === undefined || owner === '')
            throw new Error('Expected evidence from a named run');
        this.runId = owner;
        this.#ids = new Set();
        for (const item of evidence) {
            if (
                item.serviceId !== serviceId ||
                item.runId !== owner ||
                item.missing === true ||
                !item.masked
            )
                throw new Error('Foreign or missing evidence');
            this.#ids.add(item.id);
        }
    }

    require(ids: readonly string[]): void {
        if (ids.length === 0 || ids.some((id) => !this.#ids.has(id)))
            throw new Error('Missing supporting evidence');
    }
}

export class Claims {
    readonly #items = new Map<string, Claim>();

    constructor(private readonly featureId: string) {}

    add(input: Omit<Claim, 'id' | 'retracted'>): string | undefined {
        const { level, statement, origin, evidenceIds, attemptId } = input;
        const key = JSON.stringify([level, origin, statement, attemptId]);
        if (this.#items.has(key)) return;
        const id = this.featureId + '_c' + String(this.#items.size + 1);
        this.#items.set(key, {
            id,
            level,
            origin,
            statement: statement.slice(0, 4096),
            attemptId,
            evidenceIds: [...new Set(evidenceIds)],
        });
        return id;
    }

    retract(id: string, reason: string): void {
        if (reason.trim() === '' || reason.length > 4096) throw new Error('Invalid retraction');
        for (const [key, item] of this.#items) {
            if (id !== item.id) continue;
            if (item.level !== 'Inferred' || item.retracted !== undefined)
                throw new Error('Only active hypotheses may be retracted');
            this.#items.set(key, { ...item, retracted: reason });
            return;
        }
        throw new Error('Unknown claim');
    }

    snapshot(): readonly Claim[] {
        return structuredClone([...this.#items.values()]);
    }

    levels(): readonly Level[] {
        const levels = new Set<Level>();
        for (const item of this.#items.values()) {
            if (item.retracted === undefined) levels.add(item.level);
        }
        return [...levels];
    }
}
