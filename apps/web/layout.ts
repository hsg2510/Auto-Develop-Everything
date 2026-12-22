import type { ReportView, UIState } from '@ade/contracts';

/** A page of the service: all observed states that share one address pattern. */
export interface PageNode {
    readonly id: string;
    readonly title: string;
    readonly states: readonly UIState[];
    // Grid position. Columns are steps from the start page.
    readonly column: number;
    readonly row: number;
    readonly parent: string | null;
}
export interface PageLink {
    readonly from: string;
    readonly to: string;
    readonly uses: number;
}
export interface PageMap {
    readonly pages: readonly PageNode[];
    readonly links: readonly PageLink[];
    readonly columns: number;
    readonly rows: number;
}
type Links = ReadonlyMap<string, ReadonlySet<string>>;

export function rolesOf({ states, scope }: ReportView): readonly string[] {
    return [...new Set(states.map(({ role }) => role ?? scope.role))];
}
function linksBetween(view: ReportView, pageOf: ReadonlyMap<string, string>): readonly PageLink[] {
    const uses = new Map<string, PageLink>();
    for (const { from, to } of view.transitions) {
        const [start, end] = [pageOf.get(from), pageOf.get(to)];
        if (start === undefined || end === undefined || start === end) continue;
        const key = JSON.stringify([start, end]);
        uses.set(key, { from: start, to: end, uses: (uses.get(key)?.uses ?? 0) + 1 });
    }
    return [...uses.values()];
}
/** The shortest way to every page. Pages without a recorded way start a branch of their own. */
function branches(pages: readonly string[], next: Links): ReadonlyMap<string, string | null> {
    const parents = new Map<string, string | null>();
    for (const root of pages) {
        if (parents.has(root)) continue;
        parents.set(root, null);
        const queue = [root];
        for (const page of queue)
            for (const to of next.get(page) ?? []) {
                if (parents.has(to)) continue;
                parents.set(to, page);
                queue.push(to);
            }
    }
    return parents;
}
/** A page about one record is not named after the test data that a run put there. */
function titleOf(states: readonly UIState[]): string | undefined {
    const names = states.flatMap(({ observation: { headings, title } }) => headings[0] ?? title);
    return names.find((name) => !/\bade-[a-z]{6}-/u.test(name));
}
export function layoutPages(view: ReportView, role: string): PageMap {
    const states = view.states.filter((state) => (state.role ?? view.scope.role) === role);
    // The start page has the shortest recorded path.
    const ordered = states.toSorted((a, b) => a.path.length - b.path.length);
    const groups = Map.groupBy(ordered, ({ template }) => template);
    const links = linksBetween(view, new Map(states.map(({ id, template }) => [id, template])));
    const next = new Map(
        [...Map.groupBy(links, ({ from }) => from)].map(([from, items]) => [
            from,
            new Set(items.map(({ to }) => to)),
        ])
    );
    const parents = branches([...groups.keys()], next);
    const children = Map.groupBy(groups.keys(), (page) => parents.get(page) ?? null);
    const pages: PageNode[] = [];
    let rows = 0;
    const place = (id: string, column: number): number => {
        const below = (children.get(id) ?? []).map((child) => place(child, column + 1));
        const row = below[0] ?? rows++;
        const own = groups.get(id) ?? [];
        const title = titleOf(own) ?? id;
        pages.push({ id, title, states: own, column, row, parent: parents.get(id) ?? null });
        return row;
    };
    for (const root of children.get(null) ?? []) place(root, 0);
    const columns = Math.max(0, ...pages.map(({ column }) => column + 1));
    return { pages, links, columns, rows };
}
