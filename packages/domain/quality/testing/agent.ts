import type { CheckCard, Registration } from '@ade/contracts';
import { basisOf, type AgentFiles } from '../index.js';
import type { Spec } from '@ade/contracts';

/** A complete card for a criterion of `criterion()`. */
export function card(
    id: string,
    covers: readonly string[],
    patch: Partial<CheckCard> = {}
): CheckCard {
    return {
        id,
        title: 'Check of ' + covers.join(' '),
        covers,
        risk: 'People miss entries that they have added',
        start: '/todos',
        role: 'guest',
        evidence: covers.map((criterion) => ({ criterion, quote: 'The entry is in the list' })),
        reads: ['src/todos.ts'],
        accepts: [{ name: 'shown', seen: { items: ['Milk'] } }],
        rejects: covers.map((breaks) => ({
            name: 'lost ' + breaks,
            breaks,
            seen: { items: ['x'] },
        })),
        faults: covers.map((breaks) => ({
            kind: 'page',
            name: 'no entry ' + breaks,
            breaks,
            css: 'li',
            change: { to: 'removed' },
        })),
        ...patch,
    };
}
export const files: AgentFiles = new Map([
    ['src/todos.ts', { digest: 'b'.repeat(24), text: 'The entry is in the list', test: false }],
    ['tests/todos.py', { digest: 'c'.repeat(24), text: 'assert items == ["Milk"]', test: true }],
]);
export const manifest = { version: 1, excluded: [], defects: [] } as const;
export function registrationOf(
    cards: readonly CheckCard[],
    specs: readonly Spec[],
    known: AgentFiles = files
): Registration {
    return {
        version: 1,
        id: 'd'.repeat(24),
        registeredAt: 1,
        manifest,
        checks: cards.map((item) => ({
            card: item,
            module: 'a'.repeat(24),
            basis: basisOf(item, specs, known),
            proof: 'proven',
            provenAt: 1,
        })),
    };
}
