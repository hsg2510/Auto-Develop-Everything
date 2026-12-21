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
}
export interface ExplorationStrategy {
    select<T extends Candidate>(ready: readonly T[]): T | undefined;
}
function choose<T extends Candidate>(ready: readonly T[], direction: number): T | undefined {
    let best: T | undefined;
    for (const item of ready) {
        if (
            best === undefined ||
            direction * (item.depth - best.depth) < 0 ||
            (item.depth === best.depth &&
                (item.score > best.score || (item.score === best.score && item.seq < best.seq)))
        )
            best = item;
    }
    return best;
}
export class BreadthFirstStrategy implements ExplorationStrategy {
    select<T extends Candidate>(ready: readonly T[]): T | undefined {
        return choose(ready, 1);
    }
}
export class DepthFirstStrategy implements ExplorationStrategy {
    select<T extends Candidate>(ready: readonly T[]): T | undefined {
        return choose(ready, -1);
    }
}
