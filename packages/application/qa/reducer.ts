import type { QaStep } from '@ade/contracts';
import type { Cause } from '@ade/quality';
import { shorten } from '@ade/quality';
import type { Replayer, Reproduced, Scene } from './replay.js';

// Each attempt uses the service from the start again, which takes several seconds.
const ATTEMPTS = 12;
export interface Reduced {
    readonly steps: readonly QaStep[];
    readonly replay: Reproduced;
}

/**
 * Finds a shorter way to an error that a fresh visit has repeated. Only an error can be reduced:
 * a check of the document also fails when the step that should fulfil it is left out.
 */
export class Reducer {
    constructor(private readonly replayer: Replayer) {}
    /** Keeps the best result when the run is stopped, so that the bug is still reported. */
    async reduce(
        scene: Scene & { readonly cause: Cause },
        replay: Reproduced,
        signal: AbortSignal
    ): Promise<Reduced> {
        const original = { steps: scene.steps, replay };
        let left = ATTEMPTS;
        const steps = await shorten(scene.steps, async (rest) => {
            if (signal.aborted || left === 0) return false;
            left--;
            const attempt = await this.replayer.replay({ ...scene, steps: rest });
            return attempt.status === 'reproduced';
        });
        if (steps.length === scene.steps.length || signal.aborted) return original;
        // An error that comes and goes could have made any attempt look right.
        const again = await this.replayer.replay({ ...scene, steps });
        return again.status === 'reproduced' ? { steps, replay: again } : original;
    }
}
