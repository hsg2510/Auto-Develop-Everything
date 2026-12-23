import type { ActionSpec, ReportView } from '@ade/contracts';
import type { FlowItem, FlowScreen, Outcome } from './flow.js';
import { cleanName, titleOf } from './wording.js';

/** A control wherever it appears, with the use that tells most about it. */
export interface Control {
    readonly action: ActionSpec;
    // The words on it. Empty when it has none that mean anything.
    readonly name: string;
    readonly item: FlowItem;
    // Where it is met first.
    readonly screen: FlowScreen;
    // The path of the pages it leads to, or the dialog.
    readonly leads: string | null;
    readonly dialog: FlowScreen | null;
    // Part of a menu or footer that most pages share.
    readonly common: boolean;
    readonly own: boolean;
}

const weight: Readonly<Record<Outcome, number>> = {
    move: 5,
    change: 4,
    out: 3,
    same: 2,
    held: 1,
    idle: 0,
};
interface Use {
    readonly item: FlowItem;
    readonly screen: FlowScreen;
}
function best(uses: readonly Use[]): Use | undefined {
    const value = ({ item }: Use) => weight[item.outcome] * 2 + Number(item.tried);
    return uses.toSorted((a, b) => value(b) - value(a))[0];
}
/** Names on more than half of the pages, even if every page has a link of its own for it. */
function repeated(pages: readonly FlowScreen[], actions: ReadonlyMap<string, ActionSpec>) {
    const names = pages.flatMap(({ items }) => [
        ...new Set(items.map(({ actionId }) => cleanName(actions.get(actionId)?.name ?? ''))),
    ]);
    const counts = Map.groupBy(names, (name) => name);
    const often = [...counts].filter(([, uses]) => uses.length * 2 > pages.length);
    return new Set(pages.length < 4 ? [] : often.map(([name]) => name));
}

class ControlReader {
    readonly #actions: ReadonlyMap<string, ActionSpec>;
    readonly #addresses: ReadonlyMap<string, string>;
    readonly #screens: ReadonlyMap<string, FlowScreen>;
    // The path of every page by its address.
    readonly #paths: ReadonlyMap<string, string>;
    readonly #common: ReadonlySet<string>;
    constructor(
        view: ReportView,
        private readonly screens: readonly FlowScreen[]
    ) {
        this.#actions = new Map(
            view.states.flatMap(({ observation }) => observation.actions.map((a) => [a.id, a]))
        );
        this.#addresses = new Map(view.states.map(({ id, observation }) => [id, observation.url]));
        this.#screens = new Map(screens.map((screen) => [screen.id, screen]));
        const pages = screens.flatMap(({ stateIds, template }) =>
            stateIds.map((id): [string, string] => [this.#addresses.get(id) ?? '', template])
        );
        this.#paths = new Map(pages);
        this.#common = repeated(
            screens.filter(({ dialog }) => !dialog),
            this.#actions
        );
    }
    read(): readonly Control[] {
        const uses = this.screens.flatMap((screen) =>
            screen.items.map((item) => ({ item, screen }))
        );
        const groups = Map.groupBy(uses, ({ item }) => item.actionId);
        return [...groups].flatMap(([id, found]) => this.#control(id, found));
    }
    #control(id: string, found: readonly Use[]): readonly Control[] {
        const action = this.#actions.get(id);
        const use = best(found);
        const first = found.find(({ screen }) => !screen.dialog) ?? use;
        if (!action || !use || !first) return [];
        const { item } = use;
        const name = cleanName(action.name);
        const common = found.some((other) => other.item.common) || this.#common.has(name);
        const place = { action, name: titleOf(action), item, screen: first.screen, common };
        return [{ ...place, ...this.#target(action, use, first.screen) }];
    }
    #target(
        { href }: ActionSpec,
        { item }: Use,
        screen: FlowScreen
    ): Pick<Control, 'leads' | 'dialog' | 'own'> {
        const own = href !== undefined && href === this.#addresses.get(screen.id);
        const target = item.outcome === 'move' ? this.#screens.get(item.to ?? '') : undefined;
        if (target?.dialog === true) return { leads: null, dialog: target, own };
        const linked = own || href === undefined ? undefined : this.#paths.get(href);
        return { leads: target?.template ?? linked ?? null, dialog: null, own };
    }
}

/** Everything that can be used in the service, each control once. */
export function controlsOf(view: ReportView, screens: readonly FlowScreen[]): readonly Control[] {
    return new ControlReader(view, screens).read();
}
