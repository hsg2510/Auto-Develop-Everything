import type { Appearance, DesignProfile, UIState } from '@ade/contracts';

const MOST = 40;
interface Use<T> {
    readonly value: T;
    readonly uses: number;
}
function total<T>(lists: readonly (readonly Use<T>[])[]): readonly Use<T>[] {
    const sums = new Map<string, { value: T; uses: number }>();
    for (const { value, uses } of lists.flat()) {
        const key = JSON.stringify(value);
        const known = sums.get(key);
        if (known) known.uses += uses;
        else sums.set(key, { value, uses });
    }
    return [...sums.values()].toSorted((a, b) => b.uses - a.uses).slice(0, MOST);
}
/** Styles of all measured screens. Another window or language can look different for a reason. */
export function designs(states: readonly UIState[]): readonly DesignProfile[] {
    const groups = new Map<string, { id: string; look: Appearance }[]>();
    for (const { id, appearance: look } of states) {
        if (!look) continue;
        const key = JSON.stringify([look.view, look.language]);
        groups.set(key, [...(groups.get(key) ?? []), { id, look }]);
    }
    return [...groups.values()].flatMap((group) => {
        const [first] = group;
        if (!first) return [];
        const looks = group.map(({ look }) => look);
        return [
            {
                view: first.look.view,
                language: first.look.language,
                stateIds: group.map(({ id }) => id),
                typography: total(looks.map((look) => look.typography)),
                colors: total(looks.map((look) => look.colors)),
                spacing: total(looks.map((look) => look.spacing)),
                radii: total(looks.map((look) => look.radii)),
                motions: total(looks.map((look) => look.motions)),
            },
        ];
    });
}
