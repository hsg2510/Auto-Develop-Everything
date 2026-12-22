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

function keyOf(claim: Pick<Claim, 'level' | 'origin' | 'statement' | 'attemptId'>): string {
    return JSON.stringify([claim.level, claim.origin, claim.statement, claim.attemptId]);
}

export class Claims {
    readonly #items = new Map<string, Claim>();

    constructor(private readonly featureId: string) {}

    static restore(featureId: string, saved: readonly Claim[]): Claims {
        const claims = new Claims(featureId);
        for (const item of saved) {
            const key = keyOf(item);
            if (claims.#items.has(key) || item.id !== claims.#nextId())
                throw new Error('Invalid claim history');
            claims.#items.set(key, item);
        }
        return claims;
    }

    #nextId(): string {
        return this.featureId + '_c' + String(this.#items.size + 1);
    }

    add(input: Omit<Claim, 'id' | 'retracted'>): string | undefined {
        const { level, origin, evidenceIds, attemptId } = input;
        const statement = input.statement.slice(0, 4096);
        const key = keyOf({ level, origin, statement, attemptId });
        if (this.#items.has(key)) return;
        const id = this.#nextId();
        this.#items.set(key, {
            id,
            level,
            origin,
            statement,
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
