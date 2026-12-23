import type { UIState } from '@ade/contracts';

export interface ScreenName {
    readonly name: string;
    readonly detail: string;
}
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
/** Short names that tell the screens of one service apart. */
export function nameScreens(states: readonly UIState[]): readonly ScreenName[] {
    const known = repeated(
        states
            .filter(({ observation }) => observation.dialogs.length === 0)
            .map(({ observation }) => observation.title)
    );
    const names = states.map((state) => describe(state, known));
    const uses = Map.groupBy(names, ({ name }) => name);
    return states.map((state, index) => {
        const { name, detail } = names[index] ?? { name: '', detail: '' };
        if (name !== '' && uses.get(name)?.length === 1) return { name, detail };
        const [heading = ''] = state.observation.headings;
        const other = heading === name || heading === '' ? state.template : heading;
        return name === '' ? { name: other, detail } : { name, detail: detail || other };
    });
}
