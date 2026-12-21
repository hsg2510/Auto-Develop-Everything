import { scopeSchema, type ActionSpec, type Scope, type UIState } from '@ade/contracts';

export class Service {
    readonly scope: Scope;

    constructor(scope: Scope) {
        this.scope = scopeSchema.parse(scope);
        const url = new URL(scope.origin);
        if (url.origin !== scope.origin || !this.contains(scope.origin))
            throw new Error('Expected a canonical HTTP(S) origin');
    }

    contains(url: string): boolean {
        const target = URL.parse(url);
        return (
            target !== null &&
            (target.protocol === 'http:' || target.protocol === 'https:') &&
            target.username === '' &&
            target.password === '' &&
            target.origin === this.scope.origin
        );
    }
}

/** Re-bind on every dispatch. A saved candidate is never a live browser handle. */
export const ExplorationAction = Object.freeze({
    bind(actionId: string, state: UIState): ActionSpec {
        const matches = state.observation.actions.filter((action) => action.id === actionId);
        const [match] = matches;
        if (matches.length !== 1 || !match || match.ambiguous || match.disabled)
            throw new Error('Expected one available action');
        return match;
    },
});
