import { qaMoveSchema, qaReviewSchema, type QaMove, type QaReview } from '@ade/contracts';
import { z } from 'zod';
import { strictSchema } from './schema.js';
import { readAnswer } from './stream.js';

// Strict structured output knows no `oneOf`, which the unions of the contract become. The model
// therefore fills flat records, where null stands for a field that the kind does not use.
// Limits and formats of the texts are left to the contract, which checks the converted answer.
const optionalText = z.string().nullable();
const target = { role: optionalText, name: optionalText, inside: optionalText };
const wireStepSchema = z.strictObject({
    kind: z.enum([
        'open',
        'reload',
        'back',
        'click',
        'double-click',
        'hover',
        'fill',
        'select',
        'press',
        'resize',
        'remember',
    ]),
    ...target,
    value: optionalText,
    path: optionalText,
    key: z.enum(['Enter', 'Escape', 'Space', 'Tab', 'ArrowDown', 'ArrowUp']).nullable(),
    screen: z.enum(['phone', 'desktop']).nullable(),
});
type WireStep = z.infer<typeof wireStepSchema>;
const wireCheckSchema = z.strictObject({
    kind: z.enum(['text', 'count', 'control', 'value', 'same', 'address', 'clean']),
    ...target,
    text: optionalText,
    present: z.boolean().nullable(),
    count: z.int().min(0).max(10_000).nullable(),
    state: z.enum(['visible', 'hidden', 'enabled', 'disabled', 'checked', 'unchecked']).nullable(),
    value: optionalText,
    path: optionalText,
    signal: z.enum(['page-error', 'server-error']).nullable(),
});
type WireCheck = z.infer<typeof wireCheckSchema>;
const wireMoveSchema = z.strictObject({
    kind: z.enum(['act', 'conclude']),
    steps: z.array(wireStepSchema).max(6),
    conclusion: z
        .strictObject({
            verdict: z.enum(['passed', 'failed', 'blocked']),
            checks: z.array(wireCheckSchema).max(6),
            title: z.string(),
            expected: z.string(),
            actual: z.string(),
            severity: z.enum(['critical', 'major', 'minor']),
            testLevel: z.enum(['unit', 'e2e']),
            testReason: z.string(),
        })
        .nullable(),
});
const wireReviewSchema = z.strictObject({ supported: z.boolean(), reason: z.string() });

export function moveSchema(): Record<string, unknown> {
    return strictSchema(wireMoveSchema);
}
export function reviewSchema(): Record<string, unknown> {
    return strictSchema(wireReviewSchema);
}

function targetOf({ role, name, inside }: Pick<WireStep, 'role' | 'name' | 'inside'>) {
    // Models also write an empty text for "nothing".
    return { role, name, ...(inside === null || inside === '' ? {} : { inside }) };
}
// A null that a kind cannot do without stays in the result, so that the contract rejects it.
function stepOf(wire: WireStep): unknown {
    const { kind } = wire;
    switch (kind) {
        case 'open': {
            return { kind, path: wire.path };
        }
        case 'reload':
        case 'back': {
            return { kind };
        }
        case 'click':
        case 'double-click':
        case 'hover':
        case 'remember': {
            return { kind, target: targetOf(wire) };
        }
        case 'fill': {
            return { kind, target: targetOf(wire), value: wire.value };
        }
        case 'select': {
            return { kind, target: targetOf(wire), option: wire.value };
        }
        case 'press': {
            return { kind, key: wire.key };
        }
        case 'resize': {
            return { kind, screen: wire.screen };
        }
    }
}
function checkOf(wire: WireCheck): unknown {
    const { kind } = wire;
    switch (kind) {
        case 'text': {
            return { kind, text: wire.text, present: wire.present };
        }
        case 'count': {
            return { kind, text: wire.text, count: wire.count };
        }
        case 'control': {
            return { kind, target: targetOf(wire), state: wire.state };
        }
        case 'value': {
            return { kind, target: targetOf(wire), value: wire.value };
        }
        case 'same': {
            return { kind, target: targetOf(wire) };
        }
        case 'address': {
            return { kind, path: wire.path };
        }
        case 'clean': {
            return { kind, signal: wire.signal };
        }
    }
}
function moveOf(answer: unknown): QaMove {
    const { kind, steps, conclusion } = wireMoveSchema.parse(answer);
    // A conclusion next to steps would rest on a page that nobody has seen yet.
    if ((kind === 'act') !== (conclusion === null) || (kind === 'conclude' && steps.length > 0))
        throw new Error('Contradictory move');
    return qaMoveSchema.parse(
        conclusion === null
            ? { kind, steps: steps.map((step) => stepOf(step)) }
            : { kind, ...conclusion, checks: conclusion.checks.map((check) => checkOf(check)) }
    );
}

export function parseMove(stdout: string): QaMove {
    return readAnswer(stdout, moveOf);
}
export function parseReview(stdout: string): QaReview {
    return readAnswer(stdout, (answer) => qaReviewSchema.parse(answer));
}
