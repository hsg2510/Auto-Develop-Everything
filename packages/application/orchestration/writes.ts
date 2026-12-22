import type {
    Affected,
    Attempt,
    LedgerChange,
    Lease,
    Observation,
    ResourceRecord,
    Settlement,
    Step,
} from '@ade/contracts';
import { entityOf, mentions } from '@ade/scenarios';
import type { RunJournal } from './journal.js';
import type { Finding, Lookup, RecordLookup } from './lookup.js';
import type { Navigator } from './navigator.js';
import type { RequestDesk } from './requests.js';
import { digest } from './rules.js';
import { isMutation } from './scheduler.js';

const KEPT = '이 조회 화면에서 한 건으로 확인됨';
const NOT_KEPT = '이 만든 직후 화면에만 보이고, 같은 화면을 새로 열면 없음';
/** A change whose result was never seen, with the task that must not run again. */
export interface Doubt {
    readonly attempt: Attempt;
    readonly path: readonly Step[];
    readonly reason: string;
    readonly settles?: Pick<Settlement, 'taskKey'> | undefined;
}

function readable(path: readonly Step[]): readonly Step[] {
    const end = path.findIndex((step) => isMutation(step.effect));
    return end === -1 ? path : path.slice(0, end);
}

/** Looks changes up on the service, because only the service knows whether they happened. */
export class WriteDesk {
    // Creations this process has looked up. Without a finding they stay unresolved.
    readonly #checked = new Set<string>();
    constructor(
        private readonly journal: RunJournal,
        private readonly requests: RequestDesk,
        private readonly lookup: RecordLookup
    ) {}

    /** Ownership needs the marker that this run typed, seen on exactly one record. */
    #register(attempt: Attempt, { position, region }: Finding, proof = KEPT) {
        const { record, ref, now } = this.journal;
        const { marker } = attempt;
        const { resources } = record.autonomy;
        if (marker === undefined || resources.byMarker(marker)) return;
        const { state, role } = position;
        const label = this.#source(attempt)?.actions.find((a) => a.id === attempt.actionId)?.name;
        return resources.register({
            ...ref,
            id: 'res-' + digest([marker]),
            role,
            kind: entityOf(label ?? '') ?? label ?? 'record',
            marker,
            attemptId: attempt.id,
            createdAt: now,
            basis: '실행이 입력한 표식 ' + marker + proof,
            evidenceIds: state.evidenceIds,
            location: this.#place({ position, region }),
            appearance: region,
            dependsOn: this.#parents(attempt),
        });
    }
    #place({ position: { state, role, path } }: Finding): ResourceRecord['location'] {
        return { role, stateId: state.id, path: readable(path) };
    }
    #source({ from }: Attempt): Observation | undefined {
        return from === null ? undefined : this.journal.record.states.get(from)?.observation;
    }
    /** Own records named on the screen where this one was created. */
    #parents(attempt: Attempt): readonly string[] {
        const source = this.#source(attempt);
        if (!source) return [];
        const texts = [...source.headings, ...source.actions.map(({ context }) => context)];
        return this.journal.record.autonomy.resources
            .snapshot()
            .filter(({ marker }) => texts.some((text) => mentions(text, marker)))
            .map(({ id }) => id);
    }
    /** Looks up records whose proof was cut off, for example by the end of the process. */
    async catchUp(navigator: Navigator): Promise<void> {
        const { record } = this.journal;
        for (const id of record.unresolved()) {
            const attempt = record.attempt(id);
            if (attempt?.status !== 'Observed' || this.#checked.has(id)) continue;
            const from = attempt.from === null ? undefined : record.pathTo(attempt.from);
            navigator.forget();
            await this.confirm(navigator, attempt, from ?? []);
        }
    }
    /** Memory changes before the commit does, so a lapsed claim has to end the work here. */
    #hold(lease?: Lease): void {
        if (lease) this.journal.renew(lease);
    }
    /** After a visible change: proves which record it produced or how it looks now. */
    async confirm(
        navigator: Navigator,
        attempt: Attempt,
        path: readonly Step[],
        lease?: Lease
    ): Promise<void> {
        const { marker, effect } = attempt;
        const { record } = this.journal;
        if (marker === undefined) {
            if (effect === 'create') record.warn('unmarked-record');
            return;
        }
        const role = attempt.role ?? record.plan.scope.role;
        const shown = await this.lookup.shown(navigator, marker);
        const read = new Set<string>();
        const result = await this.lookup.search(navigator, { role, marker, path }, lease, read);
        if (result.status === 'interrupted') return;
        // A screen that did not open is worth another look before the run cleans up.
        if (result.status !== 'unreadable') this.#checked.add(attempt.id);
        const reopened = shown !== undefined && read.has(shown.position.state.template);
        if (result.status === 'found') await this.#keep(attempt, result.finding, lease);
        else if (result.status !== 'ambiguous' && reopened)
            await this.#transient(attempt, shown, lease);
        else record.warn(result.status === 'ambiguous' ? 'record-ambiguous' : 'record-not-found');
    }
    async #keep(attempt: Attempt, finding: Finding, lease?: Lease): Promise<void> {
        this.#hold(lease);
        const { resources } = this.journal.record.autonomy;
        const known = resources.snapshot().find(({ marker }) => marker === attempt.marker);
        const record = known
            ? resources.observe(known.id, finding.region, this.#place(finding))
            : this.#register(attempt, finding);
        if (record)
            await this.journal.commit('ResourceChanged', [{ type: 'resource', record }], lease);
    }
    /** The record was on the page, but a fresh copy of the same screen no longer has it. */
    async #transient(attempt: Attempt, shown: Finding, lease?: Lease): Promise<void> {
        this.#hold(lease);
        const { resources } = this.journal.record.autonomy;
        const added = this.#register(attempt, shown, NOT_KEPT);
        if (!added) return;
        const record = resources.skip(added.id, 'not-persisted', this.journal.now);
        await this.journal.commit('ResourceChanged', [{ type: 'resource', record }], lease);
    }

    /** Settles a change whose result was not seen. It is linked to one record or never repeated. */
    async settle(navigator: Navigator, doubt: Doubt, lease?: Lease): Promise<Lookup['status']> {
        const { attempt, path } = doubt;
        const { marker, effect } = attempt;
        const role = attempt.role ?? this.journal.record.plan.scope.role;
        // Only a creation is proven by its marker. An update leaves the same record behind.
        const result: Lookup =
            marker === undefined || effect !== 'create'
                ? { status: 'missing' }
                : await this.lookup.search(navigator, { role, marker, path }, lease);
        this.#hold(lease);
        await (result.status === 'found'
            ? this.#link(doubt, result.finding, lease)
            : this.#freeze(doubt, role, lease));
        return result.status;
    }
    async #link(doubt: Doubt, finding: Finding, lease?: Lease): Promise<void> {
        const { attempt, settles } = doubt;
        const { state } = finding.position;
        const observed: Attempt = {
            ...attempt,
            status: 'Observed',
            reason: 'reconciled',
            evidenceIds: state.evidenceIds,
        };
        const resource = this.#register(attempt, finding);
        const changes: LedgerChange[] = [
            {
                type: 'failed',
                attempt: observed,
                settles: settles ? { ...settles, outcome: 'completed', reason: null } : null,
            },
        ];
        if (resource) changes.push({ type: 'resource', record: resource });
        await this.journal.commit('AttemptFinished', changes, lease);
    }
    async #freeze({ attempt, path, reason, settles }: Doubt, role: string, lease?: Lease) {
        const unknown: Attempt = { ...attempt, status: 'Unknown', reason };
        const parked =
            settles && ({ ...settles, outcome: 'held', reason: 'write-frozen' } as const);
        const failed = { type: 'failed', attempt: unknown, settles: parked ?? null } as const;
        const question = this.#question(attempt, path, role, reason);
        await this.journal.commit('AttemptFinished', [failed, ...question], lease);
    }
    #question(attempt: Attempt, path: readonly Step[], role: string, reason: string) {
        const { marker = null, from, actionId, id } = attempt;
        const affected: Affected[] = from === null ? [] : [{ stateId: from, actionId }];
        const places = marker === null ? [[]] : this.lookup.places(role, marker, path);
        const locations = places.map((place) => ({
            role,
            path: place,
            stateId: place.at(-1)?.to ?? null,
        }));
        return this.requests.raise({
            kind: 'UncertainWrite',
            reason: '변경 결과를 확인하지 못했습니다: ' + reason,
            condition: { type: 'marker', marker, attemptId: id, locations },
            affected,
        });
    }
    /** Looks an earlier unknown change up again, after the user has checked the service. */
    async recheck(navigator: Navigator, attemptId: string): Promise<ResourceRecord | undefined> {
        const attempt = this.journal.record.attempt(attemptId);
        if (attempt?.marker === undefined) return undefined;
        const from = attempt.from === null ? undefined : this.journal.record.pathTo(attempt.from);
        const role = attempt.role ?? this.journal.record.plan.scope.role;
        const { marker } = attempt;
        const result = await this.lookup.search(navigator, { role, marker, path: from ?? [] });
        return result.status === 'found' ? this.#register(attempt, result.finding) : undefined;
    }
}
