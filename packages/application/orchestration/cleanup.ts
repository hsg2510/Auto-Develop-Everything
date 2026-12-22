import type { ActionSpec, Attempt, LedgerChange, ResourceRecord } from '@ade/contracts';
import { closestMarker } from '@ade/scenarios';
import type { RunJournal } from './journal.js';
import type { Navigator, Position } from './navigator.js';
import type { Lookup, RecordLookup } from './lookup.js';

// Opening the menu, asking for the deletion and confirming it.
const MAX_STEPS = 3;

/** Removes records this run created, through the service's own controls. */
export class CleanupDesk {
    constructor(
        private readonly journal: RunJournal,
        private readonly lookup: RecordLookup
    ) {}
    async run(navigator: Navigator): Promise<void> {
        const { resources } = this.journal.record.autonomy;
        const tried = new Set<string>();
        for (;;) {
            const item = resources.cleanupOrder().find(({ id }) => !tried.has(id));
            if (!item) break;
            tried.add(item.id);
            await this.#save(await this.#remove(navigator, item));
        }
        // Parents of a record that could not be removed never come up in the order.
        const left = resources.snapshot().filter(({ cleanup }) => cleanup.status === 'Pending');
        const { now } = this.journal;
        const kept = left.map(({ id }) => resources.block(id, 'dependents-remain', now));
        if (kept.length > 0) await this.#save(...kept);
    }
    /** Keeps the records and says why, so that a report never implies they are gone. */
    async keep(reason: string): Promise<void> {
        const { resources } = this.journal.record.autonomy;
        const kept = resources
            .cleanupOrder()
            .filter(({ cleanup }) => cleanup.status === 'Pending')
            .map((item) => resources.skip(item.id, reason, this.journal.now));
        if (kept.length > 0) await this.#save(...kept);
    }
    async #save(...records: readonly ResourceRecord[]): Promise<void> {
        const changes = records.map((record): LedgerChange => ({ type: 'resource', record }));
        await this.journal.commit('ResourceChanged', changes);
    }
    async #remove(navigator: Navigator, item: ResourceRecord): Promise<ResourceRecord> {
        const { resources } = this.journal.record.autonomy;
        // Something created inside it is still there, for example after a failed removal.
        if (resources.blockers(item.id).length > 0)
            return resources.block(item.id, 'dependents-remain', this.journal.now);
        const seen = await this.lookup.inspect(navigator, item);
        const { now } = this.journal;
        if (seen.status === 'missing' && item.cleanup.status === 'InProgress')
            // The previous process deleted it and ended before it could check.
            return resources.cleaned(item.id, now);
        if (seen.status !== 'found') return this.#absent(item, seen.status);
        if (seen.finding.region !== item.appearance)
            return resources.block(item.id, 'changed-by-others', now);
        const control = await this.#control(navigator, item);
        if (!control)
            return resources.block(item.id, 'no-permitted-delete-control', this.journal.now);
        const { position } = navigator;
        const reason = await this.#delete(navigator, item, control);
        return this.#verify(navigator, item, position, reason);
    }
    #absent({ id }: ResourceRecord, status: Exclude<Lookup['status'], 'found'>): ResourceRecord {
        const { resources } = this.journal.record.autonomy;
        const { now } = this.journal;
        switch (status) {
            case 'missing': {
                return resources.unconfirmed(id, 'not-found', now);
            }
            case 'ambiguous': {
                return resources.block(id, 'ambiguous', now);
            }
            case 'interrupted':
            case 'unreadable': {
                return resources.failed(id, status, now);
            }
        }
    }
    /**
     * The own page of a record goes away together with it, so nothing can be read there. Then the
     * screen that offered the deletion decides, because it still showed the record a moment ago.
     */
    async #look(
        navigator: Navigator,
        item: ResourceRecord,
        shown: Position | undefined
    ): Promise<Lookup> {
        const after = await this.lookup.inspect(navigator, item);
        if (after.status !== 'unreadable' || !shown) return after;
        const { state, role, path } = shown;
        if (state.id === item.location.stateId) return after;
        const location = { role, stateId: state.id, path };
        return this.lookup.inspect(navigator, { ...item, location });
    }
    async #verify(
        navigator: Navigator,
        item: ResourceRecord,
        shown: Position | undefined,
        reason: string | undefined
    ): Promise<ResourceRecord> {
        const { resources } = this.journal.record.autonomy;
        const after = await this.#look(navigator, item, shown);
        const { now } = this.journal;
        const begun = resources.byMarker(item.marker)?.cleanup.status === 'InProgress';
        if (after.status === 'missing' && begun) return resources.cleaned(item.id, now);
        if (after.status === 'found')
            return resources.failed(item.id, reason ?? 'still-visible', now);
        return resources.unconfirmed(item.id, reason ?? after.status, now);
    }

    #deletion({ state }: Position, marker: string): ActionSpec | undefined {
        const { observation } = state;
        const { policy } = this.journal.record;
        const allowed = observation.actions.filter((action) => {
            const decision = policy.evaluate(action, observation);
            return decision.kind === 'Allow' && decision.effect === 'delete';
        });
        const { resources } = this.journal.record.autonomy;
        const about = allowed.filter(
            (action) => closestMarker(action, observation, resources.markers()) === marker
        );
        // Two candidates leave open which record would go.
        return about.length === 1 ? about[0] : undefined;
    }
    async #control(navigator: Navigator, item: ResourceRecord): Promise<ActionSpec | undefined> {
        const { record } = this.journal;
        const { marker, role } = item;
        const here = navigator.position && this.#deletion(navigator.position, marker);
        if (here) return here;
        for (const state of record.states.all()) {
            const path = record.pathTo(state.id);
            if ((state.role ?? record.plan.scope.role) !== role || !path) continue;
            if (!this.#deletion({ state, path, role }, marker)) continue;
            await navigator.travel(role, path);
            return navigator.position && this.#deletion(navigator.position, marker);
        }
        return undefined;
    }
    /** Follows the confirmation the page asks for. Returns the reason when it did not finish. */
    async #delete(
        navigator: Navigator,
        item: ResourceRecord,
        control: ActionSpec
    ): Promise<string | undefined> {
        const { resources } = this.journal.record.autonomy;
        const extra = (_: unknown, { id }: Attempt): readonly LedgerChange[] => [
            { type: 'resource', record: resources.begin(item.id, id, this.journal.now) },
        ];
        let next: ActionSpec | undefined = control;
        for (let step = 0; next !== undefined && step < MAX_STEPS; step++) {
            const outcome = await navigator.act(next.id, { kind: 'cleanup', extra });
            if (outcome.status === 'uncertain') {
                await this.#unknown(item, outcome.attempt, outcome.reason);
                return outcome.reason;
            }
            if (outcome.status !== 'done')
                return outcome.status === 'held' ? outcome.reason : 'session-expired';
            next = this.#confirmation(outcome.after, next);
        }
        return undefined;
    }
    async #unknown(item: ResourceRecord, attempt: Attempt, reason: string): Promise<void> {
        const { resources } = this.journal.record.autonomy;
        await this.journal.commit('AttemptFinished', [
            { type: 'failed', attempt: { ...attempt, status: 'Unknown', reason }, settles: null },
            {
                type: 'resource',
                record: resources.begin(item.id, attempt.id, this.journal.now),
            },
        ]);
    }
    #confirmation({ state }: Position, used: ActionSpec): ActionSpec | undefined {
        const { observation } = state;
        if (observation.dialogs.length === 0) return undefined;
        const { policy } = this.journal.record;
        return observation.actions.find((action) => {
            const decision = policy.evaluate(action, observation);
            if (decision.kind !== 'Allow' || decision.withoutWrite === true) return false;
            const confirms = decision.effect === 'delete' || decision.effect === 'update';
            const inside = /(?:^| \/ )(?:alert)?dialog(?: |$)/u.test(action.context);
            return confirms && inside && action.id !== used.id;
        });
    }
}
