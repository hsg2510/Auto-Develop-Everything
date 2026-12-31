import { expect, it } from 'vitest';
import { edited } from './edits.js';

const body = { slots: [{ start: '09:00' }, { start: '10:00' }], open: true };
it.each([
    ['one place', [{ at: ['slots', 1, 'start'], set: '11:00' }], true, '11:00'],
    ['every entry', [{ at: ['slots', '*', 'start'], set: '10:00' }], true, '10:00'],
    ['the same value', [{ at: ['open'], set: true }], false, '10:00'],
    ['a place that does not exist', [{ at: ['slots', 5, 'start'], set: 'x' }], false, '10:00'],
    ['a part of a text', [{ at: ['open', 'x'], set: 1 }], false, '10:00'],
])(
    'QA-AGENT-05 tells whether an edit of %s has changed the answer',
    (_name, edits, changed, last) => {
        const result = edited(body, edits);
        expect(result.changed).toBe(changed);
        expect(result.value).toHaveProperty('slots.1.start', last);
        expect(body.slots[1]?.start).toBe('10:00');
    }
);
