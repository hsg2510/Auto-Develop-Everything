import type { Lease, ResourceRecord, Step } from '@ade/contracts';
import type { RunJournal } from './journal.js';
import type { Navigator, Position } from './navigator.js';
import { isMutation } from './scheduler.js';
import type { SessionDesk } from './sessions.js';

const MAX_PLACES = 8;
export interface Finding {
    readonly position: Position;
    readonly region: string;
}
export interface Target {
    readonly role: string;
    readonly marker: string;
    readonly path: readonly Step[];
}
export type Lookup =
    | { readonly status: 'found'; readonly finding: Finding }
    | { readonly status: 'missing' }
    | { readonly status: 'ambiguous' }
    | { readonly status: 'interrupted' }
    // At least one screen did not open, so the record may still be there.
    | { readonly status: 'unreadable' };

const pathOf = (url: string) => new URL(url).pathname;

/** Finds a record by its marker on screens that can be reached by reading. */
export class RecordLookup {
    constructor(
        private readonly journal: RunJournal,
        private readonly sessions: SessionDesk
    ) {}
    /** Reading screens that may list the record, nearest to where it was entered. */
    places(role: string, marker: string, path: readonly Step[]): readonly (readonly Step[])[] {
        const { record } = this.journal;
        const before = path.findIndex(
            (step) => step.input?.marker === marker || isMutation(step.effect)
        );
        const readable = path.slice(0, before === -1 ? path.length : before);
        // Later steps stay on the last page that was opened. A filter among them can hide records.
        const page = readable.slice(0, readable.findLastIndex((s) => s.effect === 'read') + 1);
        const routes: (readonly Step[])[] = [page, readable];
        for (let end = page.length - 1; end > 0; end--) routes.push(page.slice(0, end));
        const seen = new Set<string>();
        for (const state of record.states.all()) {
            const known = record.pathTo(state.id);
            const same = (state.role ?? record.plan.scope.role) === role;
            if (!known || !same || seen.has(state.template)) continue;
            seen.add(state.template);
            if (known.every((step) => step.effect === 'read')) routes.push(known);
        }
        const unique = new Map(
            [...routes, []].map((r) => [r.map((step) => step.actionId).join('/'), r])
        );
        return [...unique.values()].slice(0, MAX_PLACES);
    }
    async #visit(
        navigator: Navigator,
        target: Target,
        lease?: Lease,
        read?: Set<string>
    ): Promise<Lookup> {
        const { role, path, marker } = target;
        const travel = async () => navigator.travel(role, path, lease, 'reconcile');
        let outcome = await travel();
        // Without a new session the record would stay behind on the service.
        if (outcome.status === 'lost' && (await this.sessions.regain(role, navigator.session)))
            outcome = await travel();
        const { position } = navigator;
        if (outcome.status !== 'done' || !position) {
            const stopped = outcome.status === 'lost' || this.journal.stop(true, true) !== null;
            return { status: stopped ? 'interrupted' : 'unreadable' };
        }
        const reading = await navigator.locate(marker);
        if (!reading) return { status: 'unreadable' };
        read?.add(position.state.template);
        const { matches, regions } = reading;
        if (matches > 1) return { status: 'ambiguous' };
        const [region] = regions;
        if (matches === 0 || region === undefined) return { status: 'missing' };
        return { status: 'found', finding: { position, region } };
    }
    /** `read` collects the kinds of screens that were opened without finding the record. */
    async search(
        navigator: Navigator,
        target: Target,
        lease?: Lease,
        read = new Set<string>()
    ): Promise<Lookup> {
        const { role, marker } = target;
        let status: 'missing' | 'unreadable' = 'missing';
        for (const path of this.places(role, marker, target.path)) {
            const result = await this.#visit(navigator, { role, marker, path }, lease, read);
            if (result.status === 'unreadable') status = 'unreadable';
            else if (result.status !== 'missing') return result;
        }
        return { status };
    }
    /** Checks one known screen only, for a record whose place is already recorded. */
    async inspect(navigator: Navigator, item: ResourceRecord): Promise<Lookup> {
        const { role, path, stateId } = item.location;
        const result = await this.#visit(navigator, { role, path, marker: item.marker });
        if (result.status !== 'missing') return result;
        // A redirect or an error page does not prove that the record is gone.
        const before = this.journal.record.states.get(stateId ?? '')?.observation.url;
        const now = navigator.position?.state.observation.url;
        const same = before !== undefined && now !== undefined && pathOf(before) === pathOf(now);
        return same ? result : { status: 'unreadable' };
    }

    async shown(navigator: Navigator, marker: string): Promise<Finding | undefined> {
        const { position } = navigator;
        if (!position) return undefined;
        const reading = await navigator.locate(marker);
        const [region] = reading?.regions ?? [];
        return reading?.matches === 1 && region !== undefined ? { position, region } : undefined;
    }
}
