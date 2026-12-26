import type { Catalog, Job } from './catalog.js';
import type { FlowScreen } from './flow.js';

/** A screen below the one that first led to it, with the functions that start on it. */
export interface Branch {
    readonly screenId: string;
    // IDs of the functions.
    readonly jobs: readonly string[];
    // Functions of the menu that every screen has. Only the first screen lists them.
    readonly shared: readonly string[];
    readonly children: readonly Branch[];
}

/** The screen on which a person starts to use the function. */
function startOf(job: Job, screens: readonly FlowScreen[]): string | undefined {
    const [choice] = job.choices;
    if (choice !== undefined) return screens.find(({ id }) => id === choice)?.parent ?? choice;
    // What stands inside a dialog belongs to the button that opens it.
    const outside = job.controls.filter(({ part }) => part !== 'inside');
    const controls = outside.length > 0 ? outside : job.controls;
    const used = new Set(controls.map(({ screenId }) => screenId));
    return screens.find(({ id }) => used.has(id))?.id;
}

/** The tree of the map. Every screen and every function has exactly one place in it. */
export function projectBranches(
    screens: readonly FlowScreen[],
    { areas }: Pick<Catalog, 'areas'>
): readonly Branch[] {
    const [first] = screens;
    const jobs = areas.flatMap((area) => area.jobs);
    // Most products have a button to buy them. The menu is also on the first screen.
    const menu = ({ shared, controls }: Job) =>
        shared && controls.some(({ screenId }) => screenId === first?.id);
    const shared = jobs.filter((job) => menu(job)).map(({ id }) => id);
    const local = Map.groupBy(
        jobs.filter((job) => !menu(job)),
        (job) => startOf(job, screens) ?? first?.id
    );
    const children = Map.groupBy(screens, ({ parent }) => parent);
    const branch = (screen: FlowScreen): Branch => ({
        screenId: screen.id,
        jobs: (local.get(screen.id) ?? []).map(({ id }) => id),
        shared: screen === first ? shared : [],
        children: (children.get(screen.id) ?? []).map((child) => branch(child)),
    });
    return (children.get(null) ?? []).map((root) => branch(root));
}
