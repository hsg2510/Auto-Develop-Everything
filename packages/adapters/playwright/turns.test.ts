import { setImmediate as turn } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { inTurns } from './turns.js';

describe('BUSY-COMPUTER-02 asks about 20 elements at a time', () => {
    it('answers in the order of the elements', async () => {
        let [asked, most] = [0, 0];
        const items = Array.from({ length: 1050 }, (_, index) => index);
        const answers = await inTurns(items, async (item) => {
            asked++;
            most = Math.max(most, asked);
            // Later elements answer first.
            for (let left = item % 3; left < 3; left++) await turn();
            asked--;
            return item * 2;
        });
        expect(answers).toEqual(items.map((item) => item * 2));
        expect(most).toBe(20);
    });
    it('asks nothing without elements', async () => {
        expect(await inTurns([], () => Promise.reject(new Error('asked')))).toEqual([]);
    });
    it('fails with the first element that does not answer', async () => {
        const answers = inTurns([1, 2, 3], (item) =>
            item === 2 ? Promise.reject(new Error('no answer')) : Promise.resolve(item)
        );
        await expect(answers).rejects.toThrow('no answer');
    });
});
