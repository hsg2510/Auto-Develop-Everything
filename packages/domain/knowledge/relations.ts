import type { FeatureRelation, UIState } from '@ade/contracts';

function ordered(edge: FeatureRelation): FeatureRelation {
    const symmetric = edge.kind === 'ALTERNATIVE_TO' || edge.kind === 'CONFLICTS_WITH';
    if (symmetric && edge.to < edge.from) return { ...edge, from: edge.to, to: edge.from };
    return { ...edge };
}

function opensSubmenu(before: UIState, after: UIState, actionId: string): boolean {
    if (after.observation.dialogs.length > before.observation.dialogs.length) return true;
    return (
        before.observation.actions.some((a) => a.id === actionId && a.expanded === false) &&
        after.observation.actions.some((a) => a.id === actionId && a.expanded === true)
    );
}

export class Relations {
    readonly #edges = new Map<string, FeatureRelation>();
    readonly #children = new Map<string, Set<string>>();

    #reachable(from: string, to: string): boolean {
        const queue = new Set([from]);
        for (const node of queue) {
            if (node === to) return true;
            for (const child of this.#children.get(node) ?? []) queue.add(child);
        }
        return false;
    }

    link(relation: FeatureRelation): void {
        const edge = ordered(relation);
        const { from, to, kind } = edge;
        if (from === to || edge.basis.trim() === '') throw new Error('Invalid feature relation');
        const key = JSON.stringify([kind, from, to]);
        if (this.#edges.has(key)) return;
        if (kind === 'CONTAINS') {
            if (this.#reachable(to, from)) throw new Error('Circular feature hierarchy');
            const children = this.#children.get(from) ?? new Set<string>();
            children.add(to);
            this.#children.set(from, children);
        }
        this.#edges.set(key, edge);
    }

    connect(
        from: string,
        actionId: string,
        before: UIState,
        after: UIState,
        featureId: (stateId: string, actionId: string) => string | null
    ): void {
        const old = new Map<string | null, boolean>();
        for (const action of before.observation.actions) {
            const id = featureId(before.id, action.id);
            old.set(id, old.get(id) === true || !action.disabled);
        }
        const nested = opensSubmenu(before, after, actionId);
        const basis = [before.id, actionId, after.id].join(' → ');
        for (const action of after.observation.actions) {
            const to = featureId(after.id, action.id);
            if (to === null || from === to || old.get(to) === true) continue;
            if (old.has(to)) {
                if (!action.disabled) this.link({ from, to, kind: 'ENABLES', basis });
                continue;
            }
            this.link({ from, to, kind: 'LEADS_TO', basis });
            if (nested && !this.#reachable(to, from))
                this.link({ from, to, kind: 'CONTAINS', basis });
        }
    }

    snapshot(): readonly FeatureRelation[] {
        return [...this.#edges.values()].map((edge) => ({ ...edge }));
    }
}
