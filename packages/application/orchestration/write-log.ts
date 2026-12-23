import type { Attempt } from '@ade/contracts';
import { markerFor } from '@ade/scenarios';
import { isMutation } from './scheduler.js';

/** Remembers which changes were sent, so that neither a control nor a marker is used twice. */
export class WriteLog {
    // Controls with the attempts that may have changed something through them.
    readonly #controls = new Map<string, Set<string>>();
    readonly #harmless = new Set<string>();
    // Controls that asked for a change while none was allowed.
    readonly #asking = new Set<string>();
    // Attempts without a result so far.
    readonly #open = new Set<string>();
    readonly #records = new Set<string>();
    readonly #markers = new Set<string>();
    #ordinal = 0;
    constructor(private readonly runId: string) {}
    /** Called before the browser is, because afterwards nobody may be left to remember it. */
    intend(attempt: Attempt): void {
        const { id, status, effect, actionId, marker, input, local } = attempt;
        const used = input?.marker ?? marker;
        if (used !== undefined) this.#markers.add(used);
        // A reservation that never reached the browser leaves the control usable.
        if (status === 'Reserved' || !isMutation(effect)) return;
        if (status === 'Dispatching') this.#open.add(id);
        else this.#open.delete(id);
        if (local === true) {
            this.#release(attempt);
            this.#harmless.add(actionId);
            return;
        }
        this.#controls.set(actionId, (this.#controls.get(actionId) ?? new Set()).add(id));
        if (marker !== undefined) this.#records.add(marker);
    }
    /** The browser refused the call before anything was sent. */
    withdraw(attempt: Attempt): void {
        const { marker, effect, reason, actionId } = attempt;
        this.#release(attempt);
        if (reason === 'write-needed') this.#asking.add(actionId);
        // An update or a deletion names a record that exists either way.
        if (marker !== undefined && effect === 'create') this.#records.delete(marker);
    }
    #release({ id, actionId }: Attempt): void {
        const attempts = this.#controls.get(actionId);
        this.#open.delete(id);
        attempts?.delete(id);
        if (attempts?.size === 0) this.#controls.delete(actionId);
    }
    /**
     * Controls that were used while every change was refused, and that requested none. Another
     * worker may be using one right now, which says nothing against it.
     */
    harmless(): readonly string[] {
        return [...this.#harmless].filter((id) =>
            [...(this.#controls.get(id) ?? [])].every((attempt) => this.#open.has(attempt))
        );
    }
    /** Controls that no plan can use again. */
    controls(): readonly string[] {
        const harmless = new Set(this.harmless());
        return [...this.#controls.keys()].filter((id) => !harmless.has(id));
    }
    asked(actionId: string): boolean {
        return this.#asking.has(actionId);
    }
    sent(actionId: string): boolean {
        return this.#controls.has(actionId);
    }
    /** A record with this marker may already exist. */
    spent(marker: string): boolean {
        return this.#records.has(marker);
    }
    /** A marker names at most one record, also across restarts. */
    nextMarker(): string {
        let marker: string;
        do {
            this.#ordinal++;
            marker = markerFor(this.runId, this.#ordinal);
        } while (this.#markers.has(marker));
        this.#markers.add(marker);
        return marker;
    }
}
