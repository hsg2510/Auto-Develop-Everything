import { expect, it } from 'vitest';
import { draftMove, standingOf } from './index.js';

it.each([
    ['nothing yet', 'new', undefined, [], 'restore'],
    ['the same content', 'new', 'new', [], 'same'],
    ['an earlier original', 'new', 'old', ['old'], 'restore'],
    ['own changes', 'old', 'mine', ['old'], 'keep'],
    ['own changes after a pull', 'new', 'mine', ['old'], 'keep'],
    ['a draft that was never an original', 'new', 'mine', [], 'keep'],
    ['no originals', undefined, 'mine', [], 'none'],
] as const)(
    'ADE-PROJECT-12 decides about a draft with %s',
    (_name, originals, draft, known, move) => {
        expect(draftMove({ originals, draft, known })).toBe(move);
    }
);
it.each([
    ['nothing', 'new', undefined, [], 'none'],
    ['the originals', 'new', 'new', [], 'same'],
    ['earlier originals', 'new', 'old', ['old'], 'outdated'],
    ['checks that Git does not have', 'new', 'mine', ['old'], 'unsaved'],
    ['checks of a project without originals', undefined, 'mine', [], 'unsaved'],
] as const)(
    'ADE-PROJECT-15 tells that %s is registered',
    (_name, originals, registered, known, is) => {
        expect(standingOf({ originals, registered, known })).toBe(is);
    }
);
