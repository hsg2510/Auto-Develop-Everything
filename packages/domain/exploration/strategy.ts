import type { Limits } from '@ade/contracts';
export const profiles: Readonly<Record<'quick' | 'standard' | 'deep' | 'test', Limits>> = {
    quick: {
        maxActions: 300,
        maxDepth: 8,
        maxAi: 30,
        maxDurationMs: 600_000,
        stagnation: 50,
        workers: 1,
    },
    standard: {
        maxActions: 3000,
        maxDepth: 20,
        maxAi: 300,
        maxDurationMs: 3_600_000,
        stagnation: 200,
        workers: 2,
    },
    deep: {
        maxActions: 15_000,
        maxDepth: 50,
        maxAi: 1500,
        maxDurationMs: 14_400_000,
        stagnation: 500,
        workers: 3,
    },
    test: {
        maxActions: 450,
        maxDepth: 8,
        maxAi: 1,
        maxDurationMs: 480_000,
        stagnation: 100,
        workers: 1,
    },
};
export interface Candidate {
    readonly depth: number;
    readonly seq: number;
    readonly score: number;
    // Position in a scenario plan. Lower runs first.
    readonly plan?: number | undefined;
    // Weight of missing or conflicting evidence. Zero means nothing left to check.
    readonly doubt?: number | undefined;
}
export interface ExplorationStrategy {
    select<T extends Candidate>(ready: readonly T[]): T | undefined;
}
// A negative result puts `a` first. Submission order decides any remaining tie.
type Order = (a: Candidate, b: Candidate) => number;
function first<T extends Candidate>(ready: readonly T[], order: Order): T | undefined {
    let best: T | undefined;
    for (const item of ready) {
        const difference = best === undefined ? -1 : order(item, best) || item.seq - best.seq;
        if (difference < 0) best = item;
    }
    return best;
}
export class BreadthFirstStrategy implements ExplorationStrategy {
    select<T extends Candidate>(ready: readonly T[]): T | undefined {
        return first(ready, (a, b) => a.depth - b.depth || b.score - a.score);
    }
}
export class DepthFirstStrategy implements ExplorationStrategy {
    select<T extends Candidate>(ready: readonly T[]): T | undefined {
        return first(ready, (a, b) => b.depth - a.depth || b.score - a.score);
    }
}
/** Continues planned goals only. Without a plan the caller falls back to another strategy. */
export class ScenarioStrategy implements ExplorationStrategy {
    select<T extends Candidate>(ready: readonly T[]): T | undefined {
        const planned = ready.filter((item) => item.plan !== undefined);
        return first(planned, (a, b) => (a.plan ?? 0) - (b.plan ?? 0) || b.score - a.score);
    }
}
/** Revisits features whose evidence is thin or contradictory. */
export class CoverageStrategy implements ExplorationStrategy {
    select<T extends Candidate>(ready: readonly T[]): T | undefined {
        const doubtful = ready.filter((item) => (item.doubt ?? 0) > 0);
        return first(doubtful, (a, b) => (b.doubt ?? 0) - (a.doubt ?? 0) || a.depth - b.depth);
    }
}
