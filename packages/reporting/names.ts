import type { UIState } from '@ade/contracts';
import { cleanName } from './wording.js';

export interface ScreenName {
    readonly name: string;
    readonly detail: string;
}
/** The words on the link that opens a page, for pages whose title is that of the whole service. */
export type Doors = ReadonlyMap<string, string>;

const separators = / [|·:–-] | :: /u;

/** Parts of a title that other pages repeat, such as the name of the service. */
function repeated(titles: readonly string[]): ReadonlySet<string> {
    const [start = ''] = titles;
    const pages = [...new Set(titles)].map((title) => new Set(title.split(separators)));
    const counts = new Map<string, number>();
    for (const part of pages.flatMap((parts) => [...parts]))
        counts.set(part, (counts.get(part) ?? 0) + 1);
    const home = new Set(start.split(separators));
    const common = [...counts].filter(([part, count]) => count > (home.has(part) ? 1 : 2));
    return new Set(common.map(([part]) => part));
}
function describe({ observation }: UIState, known: ReadonlySet<string>): ScreenName {
    const { title, dialogs, headings } = observation;
    const dialog = dialogs.at(-1);
    if (dialog !== undefined) return { name: dialog, detail: '' };
    const parts = title.split(separators);
    const own = parts.filter((part) => !known.has(part));
    // The start page often has nothing but the parts that all others repeat.
    const whole = own.length === 0 || own.length === parts.length ? title : own.join(' · ');
    const [, name = '', rest = ''] =
        /^(.*?)(?: [—|] (.*))?$/su.exec(whole || (headings[0] ?? '')) ?? [];
    // Some titles start with the name of the service. What follows is the page.
    if (rest !== '' && known.has(name)) return { name: rest.trim(), detail: '' };
    return { name: name.trim(), detail: rest.trim() };
}
/** Some services give all pages behind the login the title of the start page. */
export function findDoors(states: readonly UIState[]): Doors {
    const [start] = states;
    if (!start) return new Map();
    const actions = new Map(
        states.flatMap(({ observation }) => observation.actions.map((item) => [item.id, item]))
    );
    const doors = states.flatMap(({ id, observation, path }): (readonly [string, string])[] => {
        const { title, url, dialogs } = observation;
        const own = title !== start.observation.title || dialogs.length > 0;
        if (own || url === start.observation.url) return [];
        const link = path.map((step) => actions.get(step)).findLast((item) => item?.href === url);
        const name = cleanName(link?.name ?? '');
        return name === '' ? [] : [[id, name]];
    });
    return new Map(doors);
}
/** Short names that tell the screens of one service apart. */
export function nameScreens(
    states: readonly UIState[],
    doors: Doors = new Map()
): readonly ScreenName[] {
    const known = repeated(
        states
            .filter(({ observation }) => observation.dialogs.length === 0)
            .map(({ observation }) => observation.title)
    );
    const names = states.map((state) => {
        const door = doors.get(state.id);
        return door === undefined ? describe(state, known) : { name: door, detail: '' };
    });
    const uses = Map.groupBy(names, ({ name }) => name);
    return states.map((state, index) => {
        const { name, detail } = names[index] ?? { name: '', detail: '' };
        if (name !== '' && uses.get(name)?.length === 1) return { name, detail };
        const [heading = ''] = state.observation.headings;
        const other = heading === name || heading === '' ? state.template : heading;
        return name === '' ? { name: other, detail } : { name, detail: detail || other };
    });
}
