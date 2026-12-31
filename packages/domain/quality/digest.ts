import { createHash } from 'node:crypto';
import type { Criterion, Probe, Spec } from '@ade/contracts';
import { byText } from './state.js';

function sorted(_key: string, value: unknown): unknown {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
    const entries: [string, unknown][] = Object.entries(value);
    return Object.fromEntries(entries.toSorted(([one], [other]) => byText(one, other)));
}
/** SHA-256 in hex. The order in which the keys of a record were written does not matter. */
export function digestOf(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value, sorted)).digest('hex');
}

function statement(subject: Criterion | Probe): unknown {
    if ('question' in subject) return { question: subject.question };
    const { title, given, when, expected } = subject;
    return { title, given, when, expected };
}
/**
 * Digest of what a result depends on. Where a statement stands, how it is proved and how much it
 * matters are left out, because an earlier result stays true when only those change.
 */
export function subjectDigest(spec: Spec, subject: Criterion | Probe): string {
    const { codeDigest } = spec;
    return digestOf([statement(subject), { ...contextOf(spec), codeDigest }]).slice(0, 24);
}
/** Digest of what the document says, whatever the code does. */
export function statementDigest(spec: Spec, subject: Criterion | Probe): string {
    return digestOf([statement(subject), contextOf(spec)]).slice(0, 24);
}
function contextOf({ route, roles, fields, exclusions, preconditions }: Spec): object {
    // Results from before there were exclusions stay valid for a document without any.
    const left = exclusions.length === 0 ? {} : { exclusions };
    return { route, roles, fields, preconditions, ...left };
}
