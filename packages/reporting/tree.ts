import type { ReportView, FeatureRelation } from '@ade/contracts';

export interface TreeEntry {
    readonly id: string;
    readonly children: readonly TreeEntry[];
    readonly reference: boolean;
}
interface FeatureTreeNode {
    ids(): readonly string[];
    project(): TreeEntry;
}

class FeatureLeaf implements FeatureTreeNode {
    constructor(
        private readonly id: string,
        private readonly reference = false
    ) {}
    ids(): readonly string[] {
        return [this.id];
    }
    project(): TreeEntry {
        return { id: this.id, children: [], reference: this.reference };
    }
}
class FeatureGroup implements FeatureTreeNode {
    constructor(
        private readonly id: string,
        private readonly members: readonly FeatureTreeNode[]
    ) {}
    ids(): readonly string[] {
        return [...new Set([this.id, ...this.members.flatMap((n) => n.ids())])];
    }
    project(): TreeEntry {
        return { id: this.id, children: this.members.map((n) => n.project()), reference: false };
    }
}

function collect(view: ReportView): Map<string, Set<string>> {
    const edges = new Map(view.features.map((f) => [f.id, new Set<string>()]));
    if (edges.size !== view.features.length) throw new Error('Duplicate feature ID');
    for (const relation of view.relations)
        if (relation.kind === 'CONTAINS') connect(edges, relation);
    return edges;
}
function connect(edges: Map<string, Set<string>>, relation: FeatureRelation): void {
    const children = edges.get(relation.from);
    if (!children || !edges.has(relation.to)) throw new Error('Missing feature');
    children.add(relation.to);
}
export function projectTree(view: ReportView): readonly TreeEntry[] {
    const edges = collect(view);
    const parents = new Set([...edges.values()].flatMap((ids) => [...ids]));
    const visited = new Set<string>();
    const active = new Set<string>();
    function branch(id: string): FeatureTreeNode {
        if (active.has(id)) throw new Error('Feature cycle');
        if (visited.has(id)) return new FeatureLeaf(id, true);
        active.add(id);
        visited.add(id);
        const children = [...(edges.get(id) ?? [])].map((child) => branch(child));
        active.delete(id);
        return children.length > 0 ? new FeatureGroup(id, children) : new FeatureLeaf(id);
    }
    const roots = [...edges.keys()].filter((id) => !parents.has(id)).map((id) => branch(id));
    if (new Set(roots.flatMap((root) => root.ids())).size !== edges.size)
        throw new Error('Feature cycle');
    return roots.map((root) => root.project());
}
