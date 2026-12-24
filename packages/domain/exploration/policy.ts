import { changeable } from '@ade/contracts';
import type { ActionSpec, Scope, Effect, Observation } from '@ade/contracts';
import { effectAt, pays, sends, unsafeUrl } from './effects.js';
import { inRecord, ownershipConfirmed, type OwnershipView } from './ownership.js';

export type Decision = Readonly<
    | {
          kind: 'Allow';
          effect: Effect;
          /** The control may be used, but the network has to refuse every change it sends. */
          withoutWrite?: true;
          /** A person has agreed to this payment. */
          payment?: true;
      }
    | { kind: 'Deny' | 'Ask'; reason: string; effect: Effect }
>;
// A button is the explicit submission path. Enter can trigger the same write
// even when the visible submit control is disabled.
function submittedElsewhere({ key, context }: ActionSpec, { actions }: Observation): boolean {
    return (
        key === 'Enter' &&
        actions.some((b) => b.kind === 'click' && b.submit === true && b.context === context)
    );
}
function validTarget(scope: Scope, url: string): boolean {
    try {
        const target = new URL(url, scope.origin);
        return target.origin === scope.origin && !target.username && !target.password;
    } catch {
        return false;
    }
}
/** What earlier attempts and answers of the user say about a control. */
export interface ControlHistory {
    /** The user agreed to use a control that pays on exactly this screen. */
    consented(actionId: string, observation: Observation): boolean;
    /** It asked for a change when it was tried without one. */
    writes(actionId: string): boolean;
}
export class ExecutionPolicy {
    readonly #live: boolean;
    constructor(
        private readonly scope: Scope,
        private readonly ownership?: OwnershipView,
        private readonly history?: ControlHistory
    ) {
        this.#live = scope.liveChanges === true;
    }
    evaluate(action: ActionSpec, observation: Observation): Decision {
        const paid = this.#live && pays(action, observation.url);
        const agreed = paid && this.history?.consented(action.id, observation) === true;
        const effect = agreed
            ? 'update'
            : paid
              ? 'external'
              : effectAt(action, observation.url, this.#live);
        const refusal = this.refusal(action, observation, effect);
        if (refusal) return { ...refusal, effect };
        if (agreed) return { kind: 'Allow', effect, payment: true };
        if (this.#live && effect !== 'delete') return this.tried(action, effect, observation.url);
        return this.scope.policyVersion === 1
            ? { kind: 'Allow', effect }
            : this.owned(action, observation, effect);
    }
    private refusal(
        action: ActionSpec,
        observation: Observation,
        effect: Effect
    ): Readonly<{ kind: 'Deny' | 'Ask'; reason: string }> | undefined {
        const denied = this.blocked(action, observation, effect);
        if (denied !== undefined) return { kind: 'Deny', reason: denied };
        if (effect === 'external') return { kind: 'Ask', reason: 'payment-confirmation' };
        if (!observation.stable) return { kind: 'Ask', reason: 'unstable' };
        if (action.disabled) return { kind: 'Ask', reason: 'disabled' };
        const restricted = effect !== 'read' && effect !== 'ui';
        if (restricted && !changeable(this.scope))
            return { kind: 'Ask', reason: 'isolation-required' };
        return this.scope.allow.includes(effect)
            ? undefined
            : { kind: 'Ask', reason: 'permission-' + effect };
    }
    // Nobody can tell what most buttons do. They are first used while every change is refused, and
    // only one that asks for a change is used once more with it. It is never repeated after that.
    private tried(action: ActionSpec, effect: Effect, url: string): Decision {
        const known = this.history?.writes(action.id) === true;
        if (!known && (effect === 'read' || effect === 'input')) return { kind: 'Allow', effect };
        // The name of a link to its own page may be the title of that page, which sends nothing.
        const submits = action.href !== url && sends(action, effect);
        if (!known && !submits) return { kind: 'Allow', effect, withoutWrite: true };
        // Nobody could change or remove a text that a visitor has sent without its password.
        if (action.needsPassword === true)
            return { kind: 'Deny', effect, reason: 'password-needed' };
        return { kind: 'Allow', effect: known && effect !== 'create' ? 'update' : effect };
    }
    // Settings and filters also look like updates. They can be explored without writing anything.
    private owned(action: ActionSpec, observation: Observation, effect: Effect): Decision {
        const direct = effect === 'delete' || (inRecord(action) && effect === 'unknown');
        if (!direct && effect !== 'update') return { kind: 'Allow', effect };
        const alone = observation.actions.every(
            (other) => other.id === action.id || effectAt(other, observation.url) !== effect
        );
        if (ownershipConfirmed(action, observation, this.ownership, alone))
            return { kind: 'Allow', effect };
        return direct || inRecord(action)
            ? { kind: 'Ask', effect, reason: 'ownership-unconfirmed' }
            : { kind: 'Allow', effect, withoutWrite: true };
    }
    private blocked(a: ActionSpec, o: Observation, e: Effect): string | undefined {
        if (!validTarget(this.scope, o.url) || !validTarget(this.scope, a.href ?? o.url))
            return 'outside-origin';
        const paid = this.#live && pays(a, o.url);
        if (e === 'external' && !paid) return 'external-or-sensitive';
        if (paid && a.needsPassword === true) return 'password-needed';
        if (a.ambiguous || o.actions.filter((other) => other.id === a.id).length !== 1)
            return 'ambiguous';
        if (submittedElsewhere(a, o)) return 'explicit-submit-present';
        if (a.href === undefined || paid) return undefined;
        const url = new URL(a.href, o.url).href;
        return unsafeUrl(url, this.#live) ? 'unsafe-navigation' : undefined;
    }
}
