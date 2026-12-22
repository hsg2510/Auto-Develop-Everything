import type { Attempt } from '@ade/contracts';
import { markerFor } from '@ade/scenarios';
import { isMutation } from './scheduler.js';

/** Remembers which changes were sent, so that neither a control nor a marker is used twice. */
export class WriteLog {
    readonly #controls = new Set<string>();
    readonly #records = new Set<string>();
    readonly #markers = new Set<string>();
    #ordinal = 0;
    constructor(private readonly runId: string) {}
    /** Called before the browser is, because afterwards nobody may be left to remember it. */
    intend(attempt: Attempt): void {
        const { status, effect, actionId, marker, input } = attempt;
        const used = input?.marker ?? marker;
        if (used !== undefined) this.#markers.add(used);
        // A reservation that never reached the browser leaves the control usable.
        if (status === 'Reserved' || !isMutation(effect)) return;
        this.#controls.add(actionId);
        if (marker !== undefined) this.#records.add(marker);
    }
    /** The browser refused the call before anything was sent. */
    withdraw({ actionId, marker, effect }: Attempt): void {
        this.#controls.delete(actionId);
        // An update or a deletion names a record that exists either way.
        if (marker !== undefined && effect === 'create') this.#records.delete(marker);
    }
    controls(): readonly string[] {
        return [...this.#controls];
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
