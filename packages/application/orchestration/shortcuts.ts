import type { Step } from '@ade/contracts';
import type { RunRecord } from './record.js';

/** A link whose address can be opened directly instead of repeating every step before it. */
export interface Shortcut {
    readonly url: string;
    readonly role: string;
    readonly link: string;
    /** The recorded way up to the page behind the link, and its last step. */
    readonly way: readonly Step[];
    readonly last: Step;
}
// The adapter puts this in place of a private part of an address.
const masked = /\/_(?:[/#]|$)/u;
const keyOf = ({ role, link }: Pick<Shortcut, 'role' | 'link'>) => role + '/' + link;

/**
 * Knows which links lead to the same page when they are opened directly. A page may depend on
 * what happened before, so every visit is compared with the screen that the full way shows.
 */
export class Shortcuts {
    readonly #refused = new Set<string>();
    // Screens a direct visit showed instead of the recorded one.
    readonly #seen = new Map<string, Set<string>>();
    // Those that the full way showed as well: the page itself has changed.
    readonly #confirmed = new Map<string, Set<string>>();
    constructor(private readonly record: RunRecord) {}

    /** The last usable link on the way, because it saves the most steps. */
    along(role: string, path: readonly Step[]): Shortcut | undefined {
        for (const [index, step] of [...path.entries()].toReversed()) {
            const url = this.#address(role, step);
            if (url === undefined || this.#refused.has(keyOf({ role, link: step.actionId })))
                continue;
            return { url, role, link: step.actionId, way: path.slice(0, index + 1), last: step };
        }
        return undefined;
    }
    /** The policy judges the link again, since permissions may have changed since it was used. */
    #address(role: string, step: Step): string | undefined {
        const { states, policy, plan } = this.record;
        const from = states.get(step.from);
        const to = states.get(step.to);
        const link = from?.observation.actions.find(({ id }) => id === step.actionId);
        if (!from || !to || link?.href === undefined || masked.test(link.href)) return undefined;
        const decision = policy.evaluate(link, from.observation);
        const direct =
            decision.kind === 'Allow' &&
            decision.effect === 'read' &&
            // A redirect or a script decides where such a link ends.
            to.instances.includes(link.href) &&
            (to.role ?? plan.scope.role) === role;
        return direct ? link.href : undefined;
    }
    /** Whether a direct visit reached a screen that the full way leads to as well. */
    reaches(shortcut: Shortcut, stateId: string): boolean {
        const key = keyOf(shortcut);
        const expected = shortcut.last.to === stateId;
        if (expected || this.#confirmed.get(key)?.has(stateId) === true) return true;
        this.#seen.set(key, (this.#seen.get(key) ?? new Set()).add(stateId));
        return false;
    }
    /** Learns from the full way after a direct visit did not reach the expected screen. */
    compare(shortcut: Shortcut, stateId: string): void {
        const key = keyOf(shortcut);
        if (this.#seen.get(key)?.has(stateId) === true)
            this.#confirmed.set(key, (this.#confirmed.get(key) ?? new Set()).add(stateId));
        else this.#refused.add(key);
    }
}
