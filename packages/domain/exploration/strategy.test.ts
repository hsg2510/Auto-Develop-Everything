import { describe, expect, it } from 'vitest';
import {
    BreadthFirstStrategy,
    CoverageStrategy,
    DepthFirstStrategy,
    ScenarioStrategy,
    type Candidate,
} from './index.js';

const item = (seq: number, patch: Partial<Candidate> = {}): Candidate => ({
    seq,
    depth: 1,
    score: 0,
    ...patch,
});
describe('selection contract', () => {
    const ready = Object.freeze([
        item(4, { depth: 2, score: 3, plan: 1, doubt: 1 }),
        item(2, { score: 3, plan: 1, doubt: 1 }),
        item(1, { depth: 4, plan: 2, doubt: 1 }),
        item(3, { score: 3, plan: 1, doubt: 1 }),
    ]);
    it.each([
        new BreadthFirstStrategy(),
        new DepthFirstStrategy(),
        new ScenarioStrategy(),
        new CoverageStrategy(),
    ])('$constructor.name selects one of the offered items or nothing', (strategy) => {
        const chosen = strategy.select(ready);
        expect(chosen && ready.includes(chosen)).toBe(true);
        expect(strategy.select([...ready].toReversed())).toBe(chosen);
        expect(strategy.select<Candidate>([])).toBeUndefined();
    });
});
describe('ScenarioStrategy', () => {
    const strategy = new ScenarioStrategy();
    it('follows the plan order, then the score, then the submission order', () => {
        const items = [
            item(1, { score: 9 }),
            item(2, { plan: 1, score: 9 }),
            item(5, { plan: 0, score: 1 }),
            item(4, { plan: 0, score: 2, depth: 7 }),
            item(3, { plan: 0, score: 2, depth: 9 }),
        ];
        expect(strategy.select(items)?.seq).toBe(3);
    });
    it('leaves unplanned work to other strategies', () => {
        expect(strategy.select([item(1), item(2, { doubt: 3 })])).toBeUndefined();
    });
});
describe('CoverageStrategy', () => {
    const strategy = new CoverageStrategy();
    it('prefers the greatest doubt, then the shallowest and earliest', () => {
        const items = [
            item(1, { doubt: 1 }),
            item(5, { doubt: 2, depth: 2 }),
            item(4, { doubt: 2, depth: 2, score: -3 }),
            item(2, { doubt: 2, depth: 3 }),
        ];
        expect(strategy.select(items)?.seq).toBe(4);
    });
    it('ends when nothing is in doubt', () => {
        expect(strategy.select([item(1), item(2, { doubt: 0, plan: 0 })])).toBeUndefined();
    });
});
