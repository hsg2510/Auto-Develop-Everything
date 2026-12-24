import { expect, it } from 'vitest';
import { shorten } from './index.js';

/** Fails as long as all needed items are left. The items are words between spaces. */
async function shortened(items: string, needed: string) {
    const tried: string[] = [];
    const wanted = needed.split(' ');
    const rest = await shorten(items.split(' '), (kept) => {
        tried.push(kept.join(' '));
        return Promise.resolve(wanted.every((item) => item === '' || kept.includes(item)));
    });
    return { rest: rest.join(' '), tried };
}

it.each([
    ['a b c d e f g h', 'c'],
    ['a b c d e f g h', 'a h'],
    ['a b c d e f g h', 'b c g'],
    ['a b c d e f g h', 'a b c d e f g h'],
    ['a', 'a'],
    ['a b c', ''],
])('QA-RUN-11 leaves of %j only %j', async (items, needed) => {
    const { rest, tried } = await shortened(items, needed);
    expect(rest).toBe(needed);
    // Every attempt is a new visit, so none may be wasted.
    expect(new Set(tried).size).toBe(tried.length);
});
it('QA-RUN-11 needs few attempts when most of a long way does not matter', async () => {
    const long = Array.from({ length: 30 }, (_, index) => String(index)).join(' ');
    const { rest, tried } = await shortened(long, '1');
    expect(rest).toBe('1');
    expect(tried.length).toBeLessThanOrEqual(12);
});
it('has nothing to leave out of an empty list', async () => {
    expect(await shorten([], () => Promise.resolve(true))).toEqual([]);
});
