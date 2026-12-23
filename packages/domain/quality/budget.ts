function validated(limit: number): number {
    if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Invalid QA limit');
    return limit;
}
/** Model turns and browser steps of one charter. Neither is ever refunded. */
export class QaBudget {
    #turns: number;
    #steps: number;

    constructor({ maxTurns, maxSteps }: { readonly maxTurns: number; readonly maxSteps: number }) {
        this.#turns = validated(maxTurns);
        this.#steps = validated(maxSteps);
    }

    get turnsLeft(): number {
        return this.#turns;
    }

    get stepsLeft(): number {
        return this.#steps;
    }

    /** False when nothing is left. The caller must not go on then. */
    takeTurn(): boolean {
        if (this.#turns === 0) return false;
        this.#turns -= 1;
        return true;
    }

    takeStep(): boolean {
        if (this.#steps === 0) return false;
        this.#steps -= 1;
        return true;
    }
}
