import type { ReportView } from '@ade/contracts';
import { controlsOf, type Control } from './controls.js';
import type { FlowItem, FlowScreen } from './flow.js';
import { draftJobs, type Draft, type JobKind } from './jobs.js';
import { Places } from './places.js';
import { isAccount, isDeed, isPayment, isUndo } from './wording.js';

/** How much of a function the run has seen: used, left alone, elsewhere, no effect or not yet. */
export type JobStatus = 'seen' | 'held' | 'out' | 'same' | 'idle';
export interface JobControl {
    readonly name: string;
    readonly screenId: string;
    readonly item: FlowItem;
    readonly part: 'field' | 'press' | 'inside' | null;
}
/** Something a person can do in the service, with all controls that serve it. */
export interface Job {
    readonly id: string;
    readonly name: string;
    readonly kind: JobKind;
    readonly status: JobStatus;
    // Host of another service, or the code of the reason why it was not used.
    readonly note: string | null;
    readonly path: string;
    readonly where: string;
    // Part of the menu that every screen has.
    readonly shared: boolean;
    readonly controls: readonly JobControl[];
    // The pages among which a list lets choose.
    readonly choices: readonly string[];
}
export interface JobArea {
    readonly id: string;
    readonly name: string;
    readonly jobs: readonly Job[];
    // Pages of this part of the service that are only there to be read.
    readonly pages: readonly string[];
}
export interface OutsideLink {
    readonly name: string;
    readonly host: string;
    readonly controls: readonly JobControl[];
}
export interface Catalog {
    readonly service: string;
    readonly areas: readonly JobArea[];
    readonly readings: readonly string[];
    readonly links: readonly OutsideLink[];
    // Links to pages of the service that the run did not get to.
    readonly unopened: readonly JobControl[];
    // Controls that lead to a page, by the path of that page.
    readonly ways: Readonly<Record<string, readonly JobControl[]>>;
    // Controls that are no function of their own, such as the one that closes a text again.
    readonly rest: Readonly<Record<string, readonly JobControl[]>>;
}

const ACCOUNT = 'account';
const EVERYWHERE = 'everywhere';
const titles: Readonly<Record<string, string>> = { [ACCOUNT]: '계정', [EVERYWHERE]: '모든 화면' };
const refusals: ReadonlySet<string> = new Set([
    'external-or-sensitive',
    'isolation-required',
    'ownership-unconfirmed',
    'payment-confirmation',
    'password-needed',
    'unsafe-navigation',
    'login-required',
    'login-offered',
    'login-declined',
    'login-disabled',
    'mfa-required',
    'forbidden',
    'write-guard',
    'awaiting-request',
]);
const entry = ({ name, screen, item }: Control, part: JobControl['part'] = null): JobControl => ({
    name,
    screenId: screen.id,
    item,
    part,
});
/** Words that the first page shares with others come before words that only others share. */
const rank = (title: string, [part, uses]: readonly [string, readonly string[]]): number =>
    uses.length + (title.includes(part) ? 1000 : 0);
const entries = (groups: ReadonlyMap<string, readonly Control[]>) =>
    Object.fromEntries([...groups].map(([key, all]) => [key, all.map((item) => entry(item))]));

class CatalogBuilder {
    readonly #places: Places;
    readonly #controls: readonly Control[];
    readonly #local = new Map<string, Control[]>();
    readonly #inside = new Map<string, readonly Control[]>();
    readonly #ways = new Map<string, Control[]>();
    readonly #rest = new Map<string, Control[]>();
    readonly #links: Control[] = [];
    readonly #unopened: Control[] = [];
    readonly #signedIn: boolean;
    constructor(
        private readonly view: ReportView,
        private readonly screens: readonly FlowScreen[]
    ) {
        this.#controls = controlsOf(view, screens);
        this.#places = new Places(view, screens, this.#controls);
        this.#signedIn = (view.autonomy?.sessions ?? []).length > 0;
    }
    build(): Catalog {
        for (const control of this.#controls) this.#sort(control);
        const drafts = [...this.#local].flatMap(([path, controls]) =>
            this.#draft(path, controls, path in titles ? '' : this.#places.title(path))
        );
        // Dialogs that no known control opens, such as one that greets every visitor.
        for (const [id, controls] of this.#inside) {
            const dialog = this.screens.find((screen) => screen.id === id);
            if (dialog) drafts.push(...this.#draft(dialog.template, controls, dialog.name));
        }
        const jobs = [...this.#lists(), ...this.#worthwhile(drafts)];
        const areas = this.#areas(jobs);
        return {
            service: this.#service(),
            areas,
            readings: this.#readings(areas),
            links: this.#outside(),
            unopened: this.#unopened.map((control) => entry(control)),
            ways: entries(this.#ways),
            rest: entries(this.#rest),
        };
    }
    #draft(path: string, controls: readonly Control[], title: string): readonly Draft[] {
        const noun = path in titles ? '' : this.#places.noun(path);
        const { drafts, skipped } = draftJobs(controls, this.#inside, { path, noun, title });
        for (const control of skipped) this.#put(this.#rest, 'here', control);
        return drafts;
    }
    #put(groups: Map<string, Control[]>, key: string, control: Control): void {
        const group = groups.get(key);
        if (group) group.push(control);
        else groups.set(key, [control]);
    }
    /** Every control goes to exactly one place. */
    #sort(control: Control): void {
        const { name, leads } = control;
        const idle = this.#idle(control);
        if (idle === 'support') this.#put(this.#rest, idle, control);
        else if (name !== '' && isAccount(name)) this.#put(this.#local, ACCOUNT, control);
        else if (leads !== null && idle === 'undo') this.#put(this.#rest, idle, control);
        else if (leads !== null && this.#isWay(control)) this.#put(this.#ways, leads, control);
        else if (idle === 'nameless') this.#put(this.#rest, idle, control);
        else if (this.#isUnopened(control)) this.#unopened.push(control);
        else this.#keep(control, idle);
    }
    /** A control that works on the page itself or leads to another service. */
    #keep(control: Control, idle: 'here' | 'undo' | null): void {
        const { screen, common, item } = control;
        if (screen.dialog)
            this.#inside.set(screen.id, [...(this.#inside.get(screen.id) ?? []), control]);
        else if (common && item.outcome === 'out') this.#links.push(control);
        else if (idle === null)
            this.#put(this.#local, common ? EVERYWHERE : screen.template, control);
        else this.#put(this.#rest, idle, control);
    }
    /** Why a control does nothing that anybody would come for. */
    #idle({ action, name, own }: Control): 'support' | 'nameless' | 'here' | 'undo' | null {
        const { kind, submit } = action;
        if (kind === 'press' || kind === 'scroll') return 'support';
        if (name === '' && kind === 'hover') return 'support';
        if (name === '') return kind === 'fill' || kind === 'select' ? null : 'nameless';
        if (own && /바로 ?가기$|^skip to/iu.test(name)) return 'here';
        return isUndo(name) && submit !== true ? 'undo' : null;
    }
    #isUnopened({ action: { href }, own, item }: Control): boolean {
        if (href === undefined || own || !URL.canParse(href)) return false;
        const untried = item.outcome === 'held' || item.outcome === 'idle';
        return untried && new URL(href).origin === this.view.scope.origin;
    }
    /** A link leads somewhere. A button may do something first, such as sending a form. */
    #isWay({ action, name }: Control): boolean {
        if (action.href !== undefined) return true;
        return action.submit !== true && !isDeed(name);
    }
    #lists(): readonly Draft[] {
        return this.#places.paths.flatMap((path) => {
            const choices = this.#places.choices(path);
            if (choices.length === 0) return [];
            const noun = this.#places.noun(path);
            const what = noun === '상품' ? noun : noun + ' 항목';
            const name = what + ' ' + String(choices.length) + '개 골라 보기';
            return [{ path, kind: 'list' as const, name, controls: [], choices }];
        });
    }
    /** One link to another service does not make a page to read a function. */
    #worthwhile(drafts: readonly Draft[]): readonly Draft[] {
        const byPath = Map.groupBy(drafts, ({ path }) => path);
        return drafts.filter((draft) => {
            const [first, ...others] = byPath.get(draft.path) ?? [];
            const alone = others.length === 0 && first?.kind === 'out' && !isDeed(draft.name);
            if (!alone || draft.path === ACCOUNT) return true;
            this.#links.push(...draft.controls.map(({ control }) => control));
            return false;
        });
    }
    #areas(drafts: readonly Draft[]): readonly JobArea[] {
        const place = ({ path }: Draft) => (path in titles ? path : this.#places.area(path));
        const groups = Map.groupBy(drafts, place);
        const order = [...this.#places.paths, EVERYWHERE, ACCOUNT];
        const names = new Set<string>();
        return order.flatMap((id) => {
            const found = groups.get(id) ?? [];
            if (found.length === 0) return [];
            const name = titles[id] ?? this.#places.title(id);
            const used = new Set(found.map(({ path }) => path));
            const pages = this.#places.paths
                .filter(
                    (path) => this.#places.area(path) === id && !(path === id && used.has(path))
                )
                .flatMap((path) => this.#pageIds(path, used.has(path)));
            return [{ id, name, jobs: this.#jobs(id, name, found, names), pages }];
        });
    }
    /** A page with functions needs no second mention, unless it shares its address with others. */
    #pageIds(path: string, used = false): readonly string[] {
        const pages = this.#places.pages(path).filter(({ entry }) => entry || !used);
        const first = new Map(pages.toReversed().map(({ name, id }) => [name, id]));
        return pages.filter(({ name, id }) => first.get(name) === id).map(({ id }) => id);
    }
    /** The same thing on several pages is one function. The same words elsewhere need a place. */
    #jobs(id: string, area: string, drafts: readonly Draft[], names: Set<string>): readonly Job[] {
        const same = Map.groupBy(drafts, ({ name, kind }) =>
            JSON.stringify([kind === 'out', name.replaceAll(/\s/gu, '')])
        );
        return [...same.values()].flatMap((group, index) => {
            const [first] = group;
            if (!first) return [];
            const controls = group.flatMap((draft) => draft.controls);
            const name = names.has(first.name) ? area + ' · ' + first.name : first.name;
            names.add(first.name);
            const about = this.#status(first, controls);
            const shared = controls.length > 0 && controls.every(({ control }) => control.common);
            return [
                {
                    id: id + ' ' + String(index + 1),
                    name,
                    kind: first.kind,
                    ...about,
                    path: first.path,
                    where: shared ? '모든 화면의 메뉴' : this.#where(first.path, controls),
                    shared,
                    controls: controls.map(({ control, part }) => entry(control, part)),
                    choices: (first.choices ?? []).map((screen) => screen.id),
                },
            ];
        });
    }
    #where(path: string, controls: Draft['controls']): string {
        const all = controls.map(({ control }) => control.screen);
        const pages = all.filter(({ dialog }) => !dialog);
        const screens = pages.length > 0 ? pages : all;
        return this.#places.where(path, screens);
    }
    #status(draft: Draft, all: Draft['controls']): Pick<Job, 'status' | 'note'> {
        if (draft.kind === 'list') return { status: 'seen', note: null };
        const deciding = all.filter(({ part }) => part === 'press');
        const items = (deciding.length > 0 ? deciding : all).map(({ control }) => control.item);
        const [first] = items;
        if (draft.kind === 'out') return { status: 'out', note: first?.note ?? null };
        // Reaching the login page is not the same as signing in.
        if (draft.path === ACCOUNT && !this.#signedIn)
            return { status: 'held', note: 'login-required' };
        const did = items.some(({ outcome }) => outcome === 'change' || outcome === 'move');
        if (did) return { status: 'seen', note: null };
        const refused = items.find(
            ({ note }) => note !== null && (refusals.has(note) || note.startsWith('permission-'))
        );
        if (refused) {
            const paid = isPayment(draft.name) ? 'payment-confirmation' : refused.note;
            return { status: 'held', note: paid };
        }
        if (items.some(({ outcome }) => outcome === 'same')) return { status: 'same', note: null };
        return { status: 'idle', note: items.find(({ note }) => note !== null)?.note ?? null };
    }
    #readings(areas: readonly JobArea[]): readonly string[] {
        const used = new Set(areas.map(({ id }) => id));
        const free = this.#places.paths.filter(
            (path) => path !== this.#places.start && !used.has(this.#places.area(path))
        );
        return free.flatMap((path) => this.#pageIds(path));
    }
    #outside(): readonly OutsideLink[] {
        const hosts = Map.groupBy(this.#links, ({ item, name }) => item.note ?? name);
        return [...hosts].map(([host, controls]) => {
            const named = controls.find(({ name }) => !/바로 ?가기$/u.test(name)) ?? controls[0];
            const all = controls.map((control) => entry(control));
            return { name: named?.name ?? host, host, controls: all };
        });
    }
    /** What most titles repeat is the name of the service. */
    #service(): string {
        const titles = this.view.states.map(({ observation }) => observation.title);
        const parts = [...new Set(titles)].flatMap((title) => title.split(/ [|·:–—-] | :: /u));
        const counts = Map.groupBy(parts, (part) => part.trim());
        const own = titles[0] ?? '';
        const [first] = [...counts]
            .filter(([part, uses]) => part !== '' && uses.length > 1)
            .toSorted((a, b) => rank(own, b) - rank(own, a));
        if (first) return first[0];
        const [start] = this.screens;
        return start?.name ?? new URL(this.view.scope.origin).host;
    }
}

/** The run told as the things that a person can do in the service. */
export function projectCatalog(view: ReportView, screens: readonly FlowScreen[]): Catalog {
    return new CatalogBuilder(view, screens).build();
}
