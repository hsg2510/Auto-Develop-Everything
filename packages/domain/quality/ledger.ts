import type { QaLedger, Spec } from '@ade/contracts';
import { subjectDigest } from './digest.js';
import { byText, subjectsOf, type Subject } from './state.js';

type Entry = QaLedger['entries'][number];
export type Standing = Entry['result'] | 'unchecked' | 'outdated';

/** What the last result still says about a subject. It says nothing once its digest changed. */
export function standing({ entries }: QaLedger, spec: Spec, subject: Subject): Standing {
    const entry = entries.find(({ id }) => id === subject.id);
    if (entry === undefined) return 'unchecked';
    return entry.digest === subjectDigest(spec, subject) ? entry.result : 'outdated';
}
/** Entries stay sorted, so that a new result changes one place of the saved file. */
export function recordResult(ledger: QaLedger, entry: Entry): QaLedger {
    const others = ledger.entries.filter(({ id }) => id !== entry.id);
    const entries = [...others, entry].toSorted((one, other) => byText(one.id, other.id));
    return { ...ledger, entries };
}
/** Drops results of subjects that are gone or whose feature was removed from the service. */
export function pruneLedger(ledger: QaLedger, specs: readonly Spec[]): QaLedger {
    const current = specs.filter(({ status }) => status !== 'retired');
    const ids = new Set(current.flatMap((spec) => subjectsOf(spec).map(({ id }) => id)));
    return { ...ledger, entries: ledger.entries.filter(({ id }) => ids.has(id)) };
}
